/** The native file pipeline streams a twelve-minute range. Keep the absolute
 * index ceiling in sync with its maximum frame rate and the IPC repair path. */
const MOVIE_SECONDS = 720
const MOVIE_FRAMES = MOVIE_SECONDS * 120

/** One contract for native file output, the editor and MCP. Legacy transports
 * keep the 1,800 frame and 4 GiB aggregate limits. Files bound the working set
 * independently from the duration. All counts use a half-open time interval.
 * @param {number} width @param {number} height @param {number} fps
 * @param {number} frames @param {boolean} [file] */
function movieLimit(width,height,fps,frames,file=false) {
  if (![width,height].every(n=>Number.isInteger(n)&&n>=32&&n<=4096)) return 'Video accepts dimensions from 32 to 4096 pixels.'
  if (width%2||height%2) return 'Video requires even pixel dimensions.'
  if (!Number.isFinite(fps)||fps<1||fps>120) return 'Video requires a frame rate between 1 and 120 FPS.'
  if (!Number.isSafeInteger(frames)||frames<1) return 'Choose at least one video frame.'
  if (file) {
    if(frames>MOVIE_FRAMES||frames>Math.ceil(MOVIE_SECONDS*fps)) return 'Desktop file output accepts up to '+MOVIE_SECONDS+' seconds.'
  } else {
    if (frames>1800) return 'Video accepts at most 1,800 frames.'
    if (width*height*frames*4>4*1024**3) return 'Frame transfer exceeds 4 GiB. Choose Desktop file output or a shorter range.'
  }
}

/** Byte accounting for a single-slot pipeline. Raw volume is not resident
 * memory. Compression and native codec scratch require actual measurements.
 * @param {number} width @param {number} height @param {number} frames
 * @param {number} fps @param {number} audioBytes @param {number} [bitrateKbps] */
function movieBudget(width,height,frames,fps,audioBytes,bitrateKbps) {
  const frameBytes=width*height*4
  return {frameBytes,rawImageBytes:frameBytes*frames,audioBytes,
    targetVideoBytes:bitrateKbps?Math.ceil((bitrateKbps+(audioBytes?192:0))*125*frames/fps):undefined}
}
module.exports={movieLimit,movieBudget,MOVIE_SECONDS,MOVIE_FRAMES}
