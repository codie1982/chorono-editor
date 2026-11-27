import AVFoundation
import CoreGraphics
import Foundation
import ImageIO

struct EncodeFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}

/// Finish a validated numbered PNG sequence as an opaque H.264 MP4. Frames
/// are staged by the bundled Chorono Render worker and read once, in order.
/// AVFoundation owns codec buffers. A single frame is decoded at a time.
func encode(_ arguments: [String]) throws {
    guard arguments.count == 7,
          let width = Int(arguments[3]), let height = Int(arguments[4]),
          let fps = Int32(arguments[5]), let count = Int(arguments[6]),
          (32...4096).contains(width), (32...4096).contains(height),
          width.isMultiple(of: 2), height.isMultiple(of: 2),
          (1...120).contains(fps), (1...1800).contains(count) else {
        throw EncodeFailure("Invalid video dimensions, frame rate or frame count.")
    }
    let directory = URL(fileURLWithPath: arguments[1], isDirectory: true)
    let output = URL(fileURLWithPath: arguments[2])
    let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
    let settings: [String: Any] = [AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width, AVVideoHeightKey: height,
        AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
            AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
            AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    let adapter = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true])
    guard writer.canAdd(input) else { throw EncodeFailure("H.264 settings are unavailable on this Mac.") }
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? EncodeFailure("Could not start H.264 encoder.") }
    defer { if writer.status == .writing { writer.cancelWriting() } }
    writer.startSession(atSourceTime: .zero)
    guard let pool = adapter.pixelBufferPool else { throw EncodeFailure("Could not allocate a video pixel pool.") }
    let parent = getppid()
    for index in 0..<count {
        while !input.isReadyForMoreMediaData && writer.status == .writing && getppid() == parent {
            Thread.sleep(forTimeInterval: 0.004)
        }
        guard writer.status == .writing, getppid() == parent else {
            throw writer.error ?? EncodeFailure("H.264 encoder stopped.")
        }
        try autoreleasepool {
            let url = directory.appendingPathComponent(String(format: "frame%03d.png", index + 1))
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                  let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
                  image.width == width, image.height == height else {
                throw EncodeFailure("Could not decode PNG frame \(index + 1).")
            }
            var buffer: CVPixelBuffer?
            guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess,
                  let buffer else { throw EncodeFailure("Could not allocate video frame \(index + 1).") }
            try paint(image, into: buffer)
            guard adapter.append(buffer, withPresentationTime: CMTime(value: Int64(index), timescale: fps)) else {
                throw writer.error ?? EncodeFailure("Could not encode frame \(index + 1).")
            }
        }
    }
    writer.endSession(atSourceTime: CMTime(value: Int64(count), timescale: fps))
    input.markAsFinished()
    let finish = DispatchSemaphore(value: 0)
    writer.finishWriting { finish.signal() }
    while finish.wait(timeout: .now() + 0.05) == .timedOut {
        if getppid() != parent { throw EncodeFailure("Editor closed during video finishing.") }
    }
    guard writer.status == .completed else { throw writer.error ?? EncodeFailure("Could not finalize MP4.") }
}

/// Draw in an sRGB pixel buffer. H.264 has no alpha, so transparent pixels
/// are composited over opaque black before the Rec.709 video conversion.
func paint(_ image: CGImage, into buffer: CVPixelBuffer) throws {
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: image.width, height: image.height,
        bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: space,
        bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue) else {
        throw EncodeFailure("Could not prepare the video surface.")
    }
    let bounds = CGRect(x: 0, y: 0, width: image.width, height: image.height)
    context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    context.fill(bounds)
    context.draw(image, in: bounds)
}

do {
    try encode(CommandLine.arguments)
} catch {
    FileHandle.standardError.write(Data("\(error.localizedDescription)\n".utf8))
    exit(1)
}
