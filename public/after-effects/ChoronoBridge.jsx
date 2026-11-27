/*
 * Chorono Bridge for Adobe After Effects. Package v1, ExtendScript (ES3).
 * File > Scripts > Run Script File. This trusted script handles JSON as data.
 */
var ChoronoAfterEffectsBridge = (function () {
    var FORMAT = "chorono-after-effects";
    var MAX_PACKAGE = 32 * 1024 * 1024;
    var MAX_IMAGES = 16 * 1024 * 1024;
    var BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var LAYER_TRANSFORM = { a: "ADBE Anchor Point", p: "ADBE Position", s: "ADBE Scale",
        r: "ADBE Rotate Z", o: "ADBE Opacity" };
    var GROUP_TRANSFORM = { a: "ADBE Vector Anchor", p: "ADBE Vector Position", s: "ADBE Vector Scale",
        r: "ADBE Vector Rotation", o: "ADBE Vector Group Opacity" };
    var SHAPES = {
        sh: { match: "ADBE Vector Shape - Group" },
        rc: { match: "ADBE Vector Shape - Rect", fields: { p: "ADBE Vector Rect Position",
            s: "ADBE Vector Rect Size", r: "ADBE Vector Rect Roundness" } },
        el: { match: "ADBE Vector Shape - Ellipse", fields: { p: "ADBE Vector Ellipse Position", s: "ADBE Vector Ellipse Size" } },
        fl: { match: "ADBE Vector Graphic - Fill", fields: { c: "ADBE Vector Fill Color", o: "ADBE Vector Fill Opacity" } },
        st: { match: "ADBE Vector Graphic - Stroke", fields: { c: "ADBE Vector Stroke Color",
            o: "ADBE Vector Stroke Opacity", w: "ADBE Vector Stroke Width" } },
        gr: { match: "ADBE Vector Group" }
    };
    var STROKE_FIELDS = { lc: "ADBE Vector Stroke Line Cap", lj: "ADBE Vector Stroke Line Join",
        ml: "ADBE Vector Stroke Miter Limit" };
    var ESCAPES = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

    /** Recognize arrays from native AE value getters and the JSON reader. */
    function array(value) {
        return Object.prototype.toString.call(value) === "[object Array]";
    }

    /** Visit only direct keys such as the fixed match-name lookup tables. */
    function own(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }

    /** Parse strictly as JSON even on legacy ExtendScript hosts without JSON.
     * No expression is evaluated. Bound nesting and reject ambiguous keys. */
    function parse(text) {
        var at = text.charAt(0) === "\uFEFF" ? 1 : 0;
        /** Only the four JSON whitespace characters are allowed. */
        function whitespace() {
            while (at < text.length && " \n\r\t".indexOf(text.charAt(at)) >= 0) at++;
        }
        /** Fail at the first invalid input without surfacing package text. */
        function invalid() { throw new Error("Invalid package JSON at character " + at + "."); }
        /** Read one quoted string, keeping long base64 spans as one substring. */
        function string() {
            var start = ++at, parts = [], c, hex;
            for (; at < text.length; at++) {
                c = text.charAt(at);
                if (c === '"') {
                    parts.push(text.substring(start, at++));
                    return parts.join("");
                }
                if (c < " ") invalid();
                if (c !== "\\") continue;
                parts.push(text.substring(start, at));
                c = text.charAt(++at);
                if (c === "u") {
                    hex = text.substr(at + 1, 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex)) invalid();
                    parts.push(String.fromCharCode(parseInt(hex, 16)));
                    at += 4;
                } else {
                    if (!own(ESCAPES, c)) invalid();
                    parts.push(ESCAPES[c]);
                }
                start = at + 1;
            }
            invalid();
        }
        /** Descend through a bounded authored JSON tree. */
        function value(depth) {
            if (depth > 112) invalid();
            whitespace();
            var c = text.charAt(at), out, key, token;
            if (c === '"') return string();
            if (c === "{" || c === "[") {
                var isArray = c === "[", end = isArray ? "]" : "}";
                out = isArray ? [] : {};
                at++;
                whitespace();
                if (text.charAt(at) === end) { at++; return out; }
                while (at < text.length) {
                    whitespace();
                    if (isArray) out.push(value(depth + 1));
                    else {
                        if (text.charAt(at) !== '"') invalid();
                        key = string();
                        if (key === "__proto__" || key === "constructor" || key === "prototype" || own(out, key)) invalid();
                        whitespace();
                        if (text.charAt(at++) !== ":") invalid();
                        out[key] = value(depth + 1);
                    }
                    whitespace();
                    c = text.charAt(at++);
                    if (c === end) return out;
                    if (c !== ",") invalid();
                }
                invalid();
            }
            token = /^(true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(text.substr(at, 128));
            if (!token) invalid();
            at += token[0].length;
            if (token[0] === "true") return true;
            if (token[0] === "false") return false;
            if (token[0] === "null") return null;
            return finite(Number(token[0]));
        }
        var result = value(0);
        whitespace();
        if (at !== text.length) invalid();
        return result;
    }

    /** Quote authored names and embedded image strings for the UTF-8 envelope. */
    function quote(value) {
        return '"' + value.replace(/["\\\x00-\x1f]/g, function (c) {
            if (c === '"' || c === "\\") return "\\" + c;
            return "\\u00" + ("0" + c.charCodeAt(0).toString(16)).slice(-2);
        }) + '"';
    }

    /** Serialize only bridge-owned data. Native AE objects never reach here. */
    function stringify(value) {
        if (value === null) return "null";
        if (typeof value === "number") return String(finite(value));
        if (typeof value === "boolean") return value ? "true" : "false";
        if (typeof value === "string") return quote(value);
        var pieces = [], key, i;
        if (array(value)) {
            for (i = 0; i < value.length; i++) pieces.push(stringify(value[i]));
            return "[" + pieces.join(",") + "]";
        }
        for (key in value) if (own(value, key)) pieces.push(quote(key) + ":" + stringify(value[key]));
        return "{" + pieces.join(",") + "}";
    }

    /** Reject NaN, infinity and implicit numeric strings before setting AE properties. */
    function finite(value) {
        if (typeof value !== "number" || !isFinite(value)) throw new Error("Expected a finite package number.");
        return value;
    }

    /** Preserve the legal After Effects range and Chorono's frame pixel limit. */
    function validateComposition(comp) {
        var w = finite(comp.w), h = finite(comp.h), fps = finite(comp.fr);
        if (w < 4 || h < 4 || w > 16384 || h > 16384 || w % 1 || h % 1 || w * h * 4 > 128 * 1024 * 1024
                || fps < 1 || fps > 99 || finite(comp.op) <= finite(comp.ip) || (comp.op - comp.ip) / fps > 3600
                || !array(comp.layers) || comp.layers.length > 1024)
            throw new Error("Invalid dimensions, frame rate or layer count for the bridge.");
        return comp;
    }

    /** Read exactly the v1 data envelope before allocating native resources. */
    function readPackage(text) {
        var result = parse(text);
        if (!result || result.format !== FORMAT || result.version !== 1 || !result.composition)
            throw new Error("Unsupported Chorono After Effects package version.");
        validateComposition(result.composition);
        if (result.warnings && (!array(result.warnings) || result.warnings.length > 100))
            throw new Error("Invalid package diagnostics.");
        return result;
    }

    /** Return a 2D vector or scalar in the dimensionality of its host property. */
    function channelValue(value, dimensions) {
        if (dimensions === 1) return finite(array(value) ? value[0] : value);
        if (!array(value) || value.length < dimensions) throw new Error("Invalid package vector.");
        var result = [];
        for (var i = 0; i < dimensions; i++) result.push(finite(value[i]));
        return result;
    }

    /** Return an individual component in scalar/TwoD temporal easing math. */
    function component(value, axis) { return array(value) ? value[axis] : value; }

    /** Build the immutable property record for a static AE value. */
    function fixed(value) { return { a: 0, k: value }; }

    /** Read a static property before conversion. Animating artwork geometry or
     * paint requires a later capability. Expressions are never evaluated. */
    function staticValue(property) {
        if (property.expressionEnabled || property.numKeys > 0) throw new Error(property.name + " must be static.");
        return property.value;
    }

    /** Snap floating-point error around integer frames without rounding subframes. */
    function frameAt(seconds, fps) {
        var value = seconds * fps, whole = Math.round(value);
        return Math.abs(value - whole) <= Math.max(1, Math.abs(value)) * 9e-16 ? whole : value;
    }

    /** Convert linear/hold and non-spatial AE temporal Bézier to Lottie handles.
     * Speeds are values per second and influence is percent of segment time. */
    function readSegment(key, property, index, start, end, seconds, dimensions, spatial) {
        var types = KeyframeInterpolationType;
        var outgoing = property.keyOutInterpolationType(index);
        var incoming = property.keyInInterpolationType(index + 1);
        if (outgoing === types.HOLD) { key.h = 1; return; }
        if (spatial) {
            var a = property.keyOutSpatialTangent(index), b = property.keyInSpatialTangent(index + 1);
            if (a[0] || a[1] || b[0] || b[1] || outgoing !== types.LINEAR || incoming !== types.LINEAR
                    || property.keyRoving(index) || property.keyRoving(index + 1))
                throw new Error("Curved, eased or roving Position needs separated dimensions or baking.");
        }
        if (outgoing === types.LINEAR && incoming === types.LINEAR) return;
        var outEase = outgoing === types.BEZIER ? property.keyOutTemporalEase(index) : null;
        var inEase = incoming === types.BEZIER ? property.keyInTemporalEase(index + 1) : null;
        key.o = { x: [], y: [] };
        key.i = { x: [], y: [] };
        for (var axis = 0; axis < dimensions; axis++) {
            var slope = (component(end, axis) - component(start, axis)) / seconds;
            var x1 = outEase ? outEase[axis].influence / 100 : 1 / 3;
            var x2 = inEase ? inEase[axis].influence / 100 : 1 / 3;
            var v1 = outEase ? outEase[axis].speed : slope;
            var v2 = inEase ? inEase[axis].speed : slope;
            if (!slope && (v1 || v2)) throw new Error("An equal-value Bézier segment needs baking.");
            key.o.x.push(x1);
            key.o.y.push(slope ? x1 * v1 / slope : x1);
            key.i.x.push(1 - x2);
            key.i.y.push(slope ? 1 - x2 * v2 / slope : 1 - x2);
        }
    }

    /** Read authored transform keys in comp seconds and emit ordered frame keys. */
    function readAnimated(property, fps, dimensions, spatial) {
        if (property.expressionEnabled) throw new Error(property.name + " has an expression.");
        var count = property.numKeys;
        if (!count) return fixed(channelValue(property.value, dimensions));
        if (count > 4096) throw new Error("A transform property exceeds 4,096 keys.");
        var keys = [];
        for (var index = 1; index <= count; index++) {
            var time = property.keyTime(index), start = channelValue(property.keyValue(index), dimensions);
            var key = { t: frameAt(time, fps), s: array(start) ? start : [start] };
            if (index < count) readSegment(key, property, index, start, channelValue(property.keyValue(index + 1), dimensions),
                property.keyTime(index + 1) - time, dimensions, spatial);
            keys.push(key);
        }
        return { a: 1, k: keys };
    }

    /** Extract one split position axis from an aligned package vector channel. */
    function positionAxis(position, axis) {
        if (position.s) return axis ? position.y : position.x;
        if (position.a !== 1) return fixed(finite(position.k[axis]));
        var keys = [];
        for (var i = 0; i < position.k.length; i++) {
            var value = position.k[i], key = { t: value.t, s: [finite(value.s[axis])] };
            if (value.h) key.h = 1;
            if (value.i && value.o) {
                key.i = { x: component(value.i.x, axis), y: component(value.i.y, axis) };
                key.o = { x: component(value.o.x, axis), y: component(value.o.y, axis) };
            }
            keys.push(key);
        }
        return { a: 1, k: keys };
    }

    /** Convert one Lottie temporal handle to AE's speed/influence pair. */
    function temporalEase(handle, axis, slope, incoming) {
        if (!handle) return new KeyframeEase(slope, 100 / 3);
        var x = finite(component(handle.x, axis)), y = finite(component(handle.y, axis));
        var influence = incoming ? 1 - x : x, distance = incoming ? 1 - y : y;
        if (influence < 0 || influence > 1 || (!influence && distance && slope))
            throw new Error("This temporal Bézier cannot be represented by After Effects.");
        return new KeyframeEase(influence ? slope * distance / influence : slope, Math.max(0.1, influence * 100));
    }

    /** Restore native values and side-specific interpolation. Anchors, geometry
     * and paints use writeStatic. Frame zero is the package in-point. */
    function writeAnimated(property, channel, clock, dimensions) {
        if (!channel || channel.x !== undefined) throw new Error("Missing channel or unsupported expression.");
        if (channel.a !== 1) { property.setValue(channelValue(channel.k, dimensions)); return; }
        var keys = channel.k, values = [], times = [], index, current, prior, next, axis;
        if (!array(keys) || !keys.length || keys.length > 4096) throw new Error("Invalid package keyframe list.");
        for (index = 0; index < keys.length; index++) {
            current = keys[index];
            times.push((finite(current.t) - clock.ip) / clock.fr);
            if (index && times[index] <= times[index - 1]) throw new Error("Key times must increase.");
            values.push(channelValue(current.s, dimensions));
        }
        property.setValuesAtTimes(times, values);
        var types = KeyframeInterpolationType;
        for (index = 0; index < keys.length; index++) {
            current = keys[index]; prior = keys[index - 1]; next = keys[index + 1];
            // AE Hold belongs to the outgoing side only.
            var inType = prior && !prior.h && prior.i ? types.BEZIER : types.LINEAR;
            var outType = next && current.h ? types.HOLD : next && current.o ? types.BEZIER : types.LINEAR;
            property.setInterpolationTypeAtKey(index + 1, inType, outType);
            if (inType === types.BEZIER || outType === types.BEZIER) {
                var inEase = [], outEase = [];
                for (axis = 0; axis < dimensions; axis++) {
                    var value = component(values[index], axis);
                    var inSpeed = prior ? (value - component(values[index - 1], axis)) / (times[index] - times[index - 1]) : 0;
                    var outSpeed = next ? (component(values[index + 1], axis) - value) / (times[index + 1] - times[index]) : 0;
                    inEase.push(temporalEase(inType === types.BEZIER ? prior.i : null, axis, inSpeed, true));
                    outEase.push(temporalEase(outType === types.BEZIER ? current.o : null, axis, outSpeed, false));
                }
                if (inType === types.BEZIER && outType === types.BEZIER) {
                    property.setTemporalAutoBezierAtKey(index + 1, false);
                    property.setTemporalContinuousAtKey(index + 1, false);
                }
                property.setTemporalEaseAtKey(index + 1, inEase, outEase);
                property.setInterpolationTypeAtKey(index + 1, inType, outType);
            }
        }
    }

    /** Read static 2D anchor and the supported native transform property clocks. */
    function readTransform(group, fields, fps, shapeGroup) {
        if (shapeGroup && staticValue(group.property("ADBE Vector Skew"))) throw new Error("Group skew requires baking.");
        var position = group.property(fields.p), p;
        if (!shapeGroup && position.dimensionsSeparated) {
            p = { s: true, x: readAnimated(position.getSeparationFollower(0), fps, 1),
                y: readAnimated(position.getSeparationFollower(1), fps, 1) };
        } else p = readAnimated(position, fps, 2, position.isSpatial);
        return { a: fixed(channelValue(staticValue(group.property(fields.a)), 2)),
            p: p, s: readAnimated(group.property(fields.s), fps, 2),
            r: readAnimated(group.property(fields.r), fps, 1), o: readAnimated(group.property(fields.o), fps, 1) };
    }

    /** Read a static package property without running expressions. */
    function packageStatic(value) {
        if (!value || value.a !== 0 || value.x !== undefined) throw new Error("Expected a static package property.");
        return value.k;
    }

    /** Assign native layer pivots before keyframes. Position is separated so
     * independent non-spatial timing remains editable in the Graph Editor. */
    function writeTransform(group, fields, values, clock, shapeGroup) {
        var p = group.property(fields.p);
        group.property(fields.a).setValue(channelValue(packageStatic(values.a), 2));
        if (shapeGroup) writeAnimated(p, values.p, clock, 2);
        else {
            p.dimensionsSeparated = true;
            writeAnimated(p.getSeparationFollower(0), positionAxis(values.p, 0), clock, 1);
            writeAnimated(p.getSeparationFollower(1), positionAxis(values.p, 1), clock, 1);
        }
        writeAnimated(group.property(fields.s), values.s, clock, 2);
        writeAnimated(group.property(fields.r), values.r, clock, 1);
        writeAnimated(group.property(fields.o), values.o, clock, 1);
    }

    /** Find a supported vector operator by the stable locale-independent match name. */
    function shapeType(matchName) {
        for (var type in SHAPES) if (own(SHAPES, type) && SHAPES[type].match === matchName) return type;
        return null;
    }

    /** Read editable vector geometry and static paint following AE item order.
     * Loss is reported with the displayed group or layer name. */
    function readShapes(group, fps, report, depth) {
        if (depth > 32 || group.numProperties > 4096) throw new Error("Vector group exceeds the bridge limit.");
        var output = [], item, type, result, source, field, geometry;
        for (var index = 1; index <= group.numProperties; index++) {
            item = group.property(index);
            if (item.enabled === false) continue;
            type = shapeType(item.matchName);
            if (!type) { report(item.name + ": unsupported shape operator."); continue; }
            result = { ty: type, nm: item.name };
            try {
                if (type === "gr") {
                    result.it = readShapes(item.property("ADBE Vectors Group"), fps, report, depth + 1);
                    var tr = readTransform(item.property("ADBE Vector Transform Group"), GROUP_TRANSFORM, fps, true);
                    tr.ty = "tr";
                    result.it.push(tr);
                } else if (type === "sh") {
                    geometry = staticValue(item.property("ADBE Vector Shape"));
                    result.ks = fixed({ v: geometry.vertices, i: geometry.inTangents, o: geometry.outTangents, c: geometry.closed });
                } else {
                    source = SHAPES[type].fields;
                    for (field in source) if (own(source, field)) result[field] = fixed(staticValue(item.property(source[field])));
                    if (type === "st") {
                        for (field in STROKE_FIELDS) if (own(STROKE_FIELDS, field)) result[field] = staticValue(item.property(STROKE_FIELDS[field]));
                        if (item.property("ADBE Vector Stroke Dashes").numProperties) throw new Error("Stroke dashes require conversion.");
                    }
                    if (type === "fl") result.r = staticValue(item.property("ADBE Vector Fill Rule"));
                }
                output.push(result);
            } catch (error) { report(item.name + ": " + error.message); }
        }
        return output;
    }

    /** Set one native vector paint or geometry operator's static properties. */
    function applyShapeFields(item, data, fields) {
        for (var key in fields) if (own(fields, key) && data[key] !== undefined) {
            var value = packageStatic(data[key]);
            if (key === "c") value = [finite(value[0]), finite(value[1]), finite(value[2]), 1];
            item.property(fields[key]).setValue(value);
        }
    }

    /** Recreate AE shape groups and editable paths. Indexed property handles
     * are used only until the next addition to their owning group. */
    function writeShapes(group, records, clock, depth) {
        if (!array(records) || records.length > 4096 || depth > 32) throw new Error("Invalid package shape tree.");
        for (var i = 0; i < records.length; i++) {
            var data = records[i], type = data.ty, item, shape, paths, key;
            if (type === "tr" || data.hd) continue;
            if (!own(SHAPES, type)) throw new Error("Unsupported package shape operator: " + type);
            item = group.addProperty(SHAPES[type].match);
            if (data.nm) item.name = data.nm;
            if (type === "sh") {
                paths = packageStatic(data.ks);
                if (!array(paths.v) || paths.v.length > 8192) throw new Error("Invalid package path.");
                shape = new Shape();
                shape.vertices = paths.v;
                shape.inTangents = paths.i;
                shape.outTangents = paths.o;
                shape.closed = paths.c === true;
                item.property("ADBE Vector Shape").setValue(shape);
            } else if (type === "gr") {
                writeShapes(item.property("ADBE Vectors Group"), data.it, clock, depth + 1);
                for (var j = 0; j < data.it.length; j++) if (data.it[j].ty === "tr")
                    writeTransform(item.property("ADBE Vector Transform Group"), GROUP_TRANSFORM, data.it[j], clock, true);
            } else {
                applyShapeFields(item, data, SHAPES[type].fields);
                if (type === "fl" && data.r) item.property("ADBE Vector Fill Rule").setValue(data.r);
                if (type === "st") for (key in STROKE_FIELDS) if (own(STROKE_FIELDS, key) && data[key] !== undefined)
                    item.property(STROKE_FIELDS[key]).setValue(finite(data[key]));
            }
        }
    }

    /** Encode an AE binary File string as base64 in bounded-size pieces. */
    function encodeBase64(binary) {
        var pieces = [], piece = "", a, b, c, i;
        for (i = 0; i < binary.length; i += 3) {
            a = binary.charCodeAt(i); b = binary.charCodeAt(i + 1) || 0; c = binary.charCodeAt(i + 2) || 0;
            piece += BASE64.charAt(a >> 2) + BASE64.charAt(((a & 3) << 4) | (b >> 4))
                + (i + 1 < binary.length ? BASE64.charAt(((b & 15) << 2) | (c >> 6)) : "=")
                + (i + 2 < binary.length ? BASE64.charAt(c & 63) : "=");
            if (piece.length >= 8192) { pieces.push(piece); piece = ""; }
        }
        pieces.push(piece);
        return pieces.join("");
    }

    /** Decode canonical base64 after checking the projected decoded byte count. */
    function decodeBase64(encoded, limit) {
        if (!encoded.length || encoded.length % 4) throw new Error("Invalid base64 image.");
        var padding = encoded.slice(-2) === "==" ? 2 : encoded.slice(-1) === "=" ? 1 : 0;
        if (encoded.length / 4 * 3 - padding > limit) throw new Error("Image media exceeds the package budget.");
        var pieces = [], piece = "", a, b, c, d, i, isLast;
        for (i = 0; i < encoded.length; i += 4) {
            a = BASE64.indexOf(encoded.charAt(i)); b = BASE64.indexOf(encoded.charAt(i + 1));
            c = BASE64.indexOf(encoded.charAt(i + 2)); d = BASE64.indexOf(encoded.charAt(i + 3));
            isLast = i + 4 === encoded.length;
            if (a < 0 || b < 0 || (c < 0 && !(isLast && padding === 2 && encoded.charAt(i + 2) === "="))
                    || (d < 0 && !(isLast && padding && encoded.charAt(i + 3) === "=")))
                throw new Error("Invalid base64 image.");
            piece += String.fromCharCode((a << 2) | (b >> 4));
            if (c >= 0) piece += String.fromCharCode(((b & 15) << 4) | (c >> 2));
            if (d >= 0) piece += String.fromCharCode(((c & 3) << 6) | d);
            if (piece.length >= 8192) { pieces.push(piece); piece = ""; }
        }
        pieces.push(piece);
        return pieces.join("");
    }

    /** Borrow bytes or UTF-8 from the chosen local File and close on error. */
    function readFile(file, encoding, limit) {
        if (!file.exists || file.length < 1 || file.length > limit || !file.open("r"))
            throw new Error("Cannot open file or it exceeds its byte limit: " + file.name);
        try {
            file.encoding = encoding;
            var result = file.read(limit + 1);
            if (!file.eof || result.length > limit || file.error) throw new Error("File read failed: " + file.name);
            return result;
        } finally { file.close(); }
    }

    /** Write UTF-8 or BINARY output and check for disk and permission failures. */
    function writeFile(file, value, encoding) {
        file.encoding = encoding;
        if (!file.open("w")) throw new Error("Cannot write " + file.name + ". Check After Effects scripting preferences.");
        var completed = false;
        try { completed = file.write(value) && !file.error; }
        finally { if (!file.close()) completed = false; }
        if (!completed) throw new Error("File write failed: " + file.name);
    }

    /** Detect the still format by signature. Reject APNG and any declared MIME
     * disagreement before giving a file to the native footage importer. */
    function rasterType(bytes) {
        if (bytes.substr(0, 8) === "\x89PNG\r\n\x1a\n") {
            for (var offset = 8; offset + 12 <= bytes.length;) {
                var type = bytes.substr(offset + 4, 4);
                if (type === "acTL") throw new Error("Animated PNG requires conversion to a still.");
                if (type === "IDAT") return "png";
                offset += 12 + bytes.charCodeAt(offset) * 16777216 + bytes.charCodeAt(offset + 1) * 65536
                    + bytes.charCodeAt(offset + 2) * 256 + bytes.charCodeAt(offset + 3);
            }
            throw new Error("Incomplete PNG.");
        }
        if (bytes.substr(0, 3) === "\xff\xd8\xff") return "jpeg";
        throw new Error("After Effects bridge images must be still PNG or JPEG.");
    }

    /** Collect unique local still sources from the AE project and embed bytes. */
    function imageCollector() {
        var assets = [], sources = [], remaining = MAX_IMAGES;
        return {
            assets: assets,
            add: function (source) {
                var uri = source.file.fsName;
                for (var i = 0; i < sources.length; i++) if (sources[i] === uri) return assets[i].id;
                if (source.pixelAspect !== 1) throw new Error("Footage must use square pixels.");
                var bytes = readFile(source.file, "BINARY", remaining), mime = rasterType(bytes);
                remaining -= bytes.length;
                var id = "image-" + (assets.length + 1);
                sources.push(uri);
                assets.push({ id: id, w: source.width, h: source.height, u: "",
                    p: "data:image/" + mime + ";base64," + encodeBase64(bytes), e: 1 });
                return id;
            }
        };
    }

    /** Keep native-only warnings bounded and include the affected layer name. */
    function addWarning(warnings, message) {
        if (warnings.length < 99) warnings.push(String(message).slice(0, 512));
        else if (warnings.length === 99) warnings.push("Additional After Effects conversion warnings were omitted.");
    }

    /** Return a layer's native or diagnosed transform-only record. AE and Lottie
     * both enumerate the top painted layer first. Parent indices use that order. */
    function readLayer(layer, fps, images, warnings) {
        var result = { ddd: 0, ty: 3, ind: layer.index, nm: layer.name, sr: 1, st: 0, bm: 0,
            ip: frameAt(layer.inPoint, fps), op: frameAt(layer.outPoint, fps), hd: layer.enabled === false };
        /** Annotate all omissions at the affected layer before publication. */
        var report = function (message) { addWarning(warnings, layer.name + ": " + message); };
        if (layer.parent) result.parent = layer.parent.index;
        if (layer.threeDLayer || !layer.property("ADBE Transform Group")
                || layer.autoOrient && layer.autoOrient !== AutoOrientType.NO_AUTO_ORIENT) {
            report("3D or auto-orient needs baking. Only the layer name and parent link are kept.");
            return result;
        }
        try {
            result.ks = readTransform(layer.property("ADBE Transform Group"), LAYER_TRANSFORM, fps, false);
        } catch (error) {
            report(error.message + " Only the layer name and parent link are kept.");
            return result;
        }
        if (layer.nullLayer) return result;
        if (layer.guideLayer || layer.adjustmentLayer) { report("Guide or adjustment artwork is omitted."); return result; }
        var masks = layer.property("ADBE Mask Parade"), effects = layer.property("ADBE Effect Parade");
        if ((masks && masks.numProperties) || (effects && effects.numProperties) || layer.hasTrackMatte
                || layer.isTrackMatte || layer.motionBlur || layer.blendingMode && layer.blendingMode !== BlendingMode.NORMAL)
            report("Masks, effects, mattes, motion blur and blend modes are omitted.");
        if (layer.timeRemapEnabled || layer.stretch !== 100)
            report("Time remapping and stretch are omitted.");
        if (layer.solo) report("Solo is an editor preview setting and is omitted.");
        var vectors = layer.property("ADBE Root Vectors Group");
        if (vectors) {
            result.ty = 4;
            result.shapes = readShapes(vectors, fps, report, 0);
        } else if (layer.source instanceof FootageItem && layer.source.mainSource.isStill && layer.source.file) {
            if (!layer.source.file.exists) throw new Error(layer.name + ": referenced still is missing.");
            if (!/\.(png|jpe?g)$/i.test(layer.source.file.name)) {
                report("Still footage must be PNG or JPEG. Only its transform is retained.");
                return result;
            }
            result.ty = 2;
            result.refId = images.add(layer.source);
        } else report("Layer artwork requires conversion. Only its transform is retained.");
        return result;
    }

    /** Capture just the selected square-pixel AE composition. The snapshot is
     * read-only with respect to the user's project and includes actual still bytes. */
    function readComposition(comp) {
        var fps = comp.frameRate, warnings = [], images = imageCollector();
        var composition = validateComposition({ v: "5.12.2", nm: comp.name, w: comp.width, h: comp.height,
            fr: fps, ip: 0, op: frameAt(comp.duration, fps), ddd: 0, layers: [], assets: images.assets });
        if (comp.pixelAspect !== 1 || comp.numLayers > 1024) throw new Error("Use a square-pixel comp with at most 1,024 layers.");
        for (var index = 1; index <= comp.numLayers; index++)
            composition.layers.push(readLayer(comp.layer(index), fps, images, warnings));
        return { format: FORMAT, version: 1, composition: composition, warnings: warnings };
    }

    /** Read referenced inline stills and validate the parent graph before
     * creating any project item. IDs are safe dictionary keys, never filenames. */
    function validateLayers(comp) {
        var ids = {}, media = {}, used = {}, ordered = [], i, layer, source, cursor, visited, key;
        if (comp.assets && (!array(comp.assets) || comp.assets.length > 1024)) throw new Error("Invalid package media table.");
        for (i = 0; comp.assets && i < comp.assets.length; i++) {
            source = comp.assets[i]; key = "$" + source.id;
            if (typeof source.id !== "string" || source.id.length > 256 || own(media, key)) throw new Error("Invalid or duplicate image reference.");
            media[key] = source;
        }
        for (i = 0; i < comp.layers.length; i++) {
            layer = comp.layers[i];
            if (!layer || finite(layer.ind) % 1 || layer.ind < 1 || layer.ind > 2147483647 || own(ids, "$" + layer.ind)
                    || (layer.ty !== 2 && layer.ty !== 3 && layer.ty !== 4))
                throw new Error("Invalid or unsupported package layer.");
            ids["$" + layer.ind] = layer;
        }
        for (i = 0; i < comp.layers.length; i++) {
            layer = comp.layers[i]; cursor = layer; visited = {};
            for (var depth = 0; cursor.parent !== undefined; depth++) {
                key = "$" + cursor.ind;
                if (depth > 64 || own(visited, key) || !own(ids, "$" + cursor.parent)) throw new Error("Invalid package parenting.");
                visited[key] = true;
                cursor = ids["$" + cursor.parent];
            }
            if (layer.ty === 2) {
                key = "$" + layer.refId;
                if (!own(media, key)) throw new Error("Missing package image: " + layer.refId);
                if (!own(used, key)) { used[key] = true; ordered.push(media[key]); }
            }
        }
        return ordered;
    }

    /** Return a collision-free sibling media folder for this native import.
     * The .aep project continues to reference these files after reopening. */
    function createMediaFolder(packageFile) {
        var stem = File.decode(packageFile.name).replace(/\.json$/i, "").replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 60);
        var base = packageFile.parent.fsName + "/" + stem + "-media-" + new Date().getTime(), folder;
        for (var i = 0; i < 100; i++) {
            folder = new Folder(base + (i ? "-" + i : ""));
            if (folder.exists) continue;
            if (!folder.create()) throw new Error("Cannot create the After Effects media folder beside the package.");
            return folder;
        }
        throw new Error("Cannot allocate an After Effects media folder.");
    }

    /** Materialize only inline PNG/JPEG bytes under generated paths. Native
     * import verifies the decoded dimensions before any artwork refers to it. */
    function importStill(project, source, folder, index, state) {
        var match = typeof source.p === "string" && /^data:image\/(png|jpeg);base64,/.exec(source.p);
        if (!match) throw new Error("Only inline PNG or JPEG files are accepted by the bridge.");
        var bytes = decodeBase64(source.p.substring(match[0].length), state.remaining);
        var type = rasterType(bytes);
        if (type !== match[1]) throw new Error("Image bytes do not match the declared MIME type.");
        var w = finite(source.w), h = finite(source.h);
        if (w < 1 || h < 1 || w % 1 || h % 1 || w > 16384 || h > 16384 || w * h * 4 > 128 * 1024 * 1024)
            throw new Error("Invalid package image dimensions.");
        var file = new File(folder.fsName + "/image-" + (index + 1) + (type === "jpeg" ? ".jpg" : ".png"));
        state.files.push(file);
        writeFile(file, bytes, "BINARY");
        var options = new ImportOptions(file);
        options.sequence = false;
        var footage = project.importFile(options);
        state.items.push(footage);
        if (!footage.mainSource.isStill || footage.width !== w || footage.height !== h)
            throw new Error("After Effects decoded different image dimensions.");
        state.remaining -= bytes.length;
        return footage;
    }

    /** Create one layer at the head of the stack. The caller iterates backwards
     * to preserve authored paint order and connects parenting in a second pass. */
    function writeLayer(comp, data, media, clock, duration, state) {
        var layer = data.ty === 4 ? comp.layers.addShape() : data.ty === 2
            ? comp.layers.add(media["$" + data.refId], duration) : comp.layers.addNull(duration);
        if (data.ty === 3 && layer.source) {
            var folder = layer.source.parentFolder;
            // addNull can create source footage and a Solids folder by itself.
            if (folder && !own(state.previous, "$" + folder.id) && !own(state.implicit, "$" + folder.id)) {
                state.implicit["$" + folder.id] = true;
                state.items.push(folder);
            }
            if (!own(state.previous, "$" + layer.source.id) && !own(state.implicit, "$" + layer.source.id)) {
                state.implicit["$" + layer.source.id] = true;
                state.items.push(layer.source);
            }
        }
        layer.name = typeof data.nm === "string" ? data.nm.slice(0, 128) : "Layer";
        var start = Math.max(0, (finite(data.ip) - clock.ip) / clock.fr);
        var end = Math.min(duration, (finite(data.op) - clock.ip) / clock.fr);
        layer.startTime = 0;
        if (data.ty === 3 || end <= start) {
            layer.inPoint = 0;
            layer.outPoint = duration;
        } else {
            layer.outPoint = end;
            layer.inPoint = start;
        }
        layer.enabled = data.ty === 3 || (data.hd !== true && end > start);
        // Null defaults have a 50px pivot. A diagnosed transform-only layer without
        // a transform record has an explicit identity origin.
        var transform = data.ks || { a: fixed([0, 0]), p: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100) };
        writeTransform(layer.property("ADBE Transform Group"), LAYER_TRANSFORM, transform, clock, false);
        if (data.ty === 4) writeShapes(layer.property("ADBE Root Vectors Group"), data.shapes, clock, 0);
        return layer;
    }

    /** Best-effort rollback of only items and files created during this import. */
    function rollback(comp, state, folder) {
        if (comp) try { comp.remove(); } catch (ignored) {}
        for (var i = state.items.length - 1; i >= 0; i--) try { state.items[i].remove(); } catch (ignoredItem) {}
        for (var j = state.files.length - 1; j >= 0; j--) try { state.files[j].remove(); } catch (ignoredFile) {}
        if (folder) try { folder.remove(); } catch (ignoredFolder) {}
    }

    /** Publish a new native comp in a single Undo group. If any command fails,
     * remove the newly provisioned items and media while retaining open work. */
    function writeComposition(host, data, packageFile) {
        var clock = validateComposition(data), entries = validateLayers(clock);
        var duration = (clock.op - clock.ip) / clock.fr, project = host.project;
        var state = { files: [], items: [], remaining: MAX_IMAGES, previous: {}, implicit: {} };
        var comp, folder, media = {}, nativeLayers = {}, index, value;
        state.previous["$" + project.rootFolder.id] = true;
        for (index = 1; index <= project.numItems; index++) state.previous["$" + project.item(index).id] = true;
        host.beginUndoGroup("Import Chorono composition");
        try {
            if (entries.length) folder = createMediaFolder(packageFile);
            for (index = 0; index < entries.length; index++)
                media["$" + entries[index].id] = importStill(project, entries[index], folder, index, state);
            comp = project.items.addComp(typeof clock.nm === "string" ? clock.nm.slice(0, 128) : "Chorono",
                clock.w, clock.h, 1, duration, clock.fr);
            for (index = clock.layers.length - 1; index >= 0; index--) {
                value = clock.layers[index];
                try { nativeLayers["$" + value.ind] = writeLayer(comp, value, media, clock, duration, state); }
                catch (error) { throw new Error((value.nm || "Layer") + ": " + error.message); }
            }
            for (index = 0; index < clock.layers.length; index++) {
                value = clock.layers[index];
                if (value.parent !== undefined) nativeLayers["$" + value.ind].setParentWithJump(nativeLayers["$" + value.parent]);
            }
        } catch (error) {
            rollback(comp, state, folder);
            throw error;
        } finally { host.endUndoGroup(); }
        return { comp: comp, folder: folder };
    }

    /** Write the package to a sibling temporary path, preserving an existing
     * destination through the replacement and restoring it on rename failure. */
    function savePackage(target, packageData) {
        var suffix = new Date().getTime() + "-" + Math.floor(Math.random() * 1000000);
        var base = File.decode(target.name), temp = new File(target.fsName + ".tmp-" + suffix);
        var backup = new File(target.fsName + ".previous-" + suffix), text = stringify(packageData);
        var previous = new File(target.fsName), moved = false;
        if (text.length > MAX_PACKAGE) throw new Error("Package exceeds 32 MiB.");
        try {
            writeFile(temp, text, "UTF-8");
            if (temp.length > MAX_PACKAGE) throw new Error("Package exceeds 32 MiB.");
            if (previous.exists) {
                if (!previous.rename(File.decode(backup.name))) throw new Error("Cannot preserve the previous package.");
                moved = true;
            }
            if (!temp.rename(base)) throw new Error("Cannot save the final package.");
        } catch (error) {
            if (temp.exists) temp.remove();
            if (moved && !backup.rename(base)) throw new Error(error.message + " Previous contents are at " + backup.fsName);
            throw error;
        }
        if (moved) backup.remove();
    }

    /** Expose the two file operations without adding panels to an open project. */
    function run(host) {
        var dialog = new Window("dialog", "Chorono Bridge for After Effects");
        var buttons = dialog.add("group"), mode;
        buttons.add("button", undefined, "Export active composition").onClick = function () { mode = "export"; dialog.close(); };
        buttons.add("button", undefined, "Import Chorono package").onClick = function () { mode = "import"; dialog.close(); };
        buttons.add("button", undefined, "Cancel", { name: "cancel" });
        dialog.show();
        try {
            if (mode === "export") {
                var comp = host.project.activeItem;
                if (!(comp instanceof CompItem)) throw new Error("Open or select the composition you want to export.");
                var target = File.saveDialog("Save Chorono After Effects package (*.chorono-ae.json)");
                if (!target) return;
                if (!/\.json$/i.test(target.name)) target = new File(target.fsName + ".chorono-ae.json");
                var packageData = readComposition(comp);
                savePackage(target, packageData);
                alert("Package saved: " + target.fsName + warningText(packageData.warnings));
            } else if (mode === "import") {
                var input = File.openDialog("Open a Chorono After Effects package");
                if (!input) return;
                var data = readPackage(readFile(input, "UTF-8", MAX_PACKAGE));
                var result = writeComposition(host, data.composition, input);
                result.comp.openInViewer();
                alert("Imported editable composition. Use Save As to save the After Effects project."
                    + (result.folder ? "\nKeep the linked media folder: " + result.folder.fsName : "") + warningText(data.warnings));
            }
        } catch (error) { alert("Chorono Bridge: " + (error.message || error)); }
    }

    /** Display a compact summary. The complete diagnostics travel in the package. */
    function warningText(warnings) {
        if (!warnings || !warnings.length) return "";
        return "\n\n" + warnings.slice(0, 8).join("\n") + (warnings.length > 8 ? "\nAdditional warnings are in the package." : "");
    }

    return { run: run, readPackage: readPackage, stringify: stringify, readComposition: readComposition,
        writeComposition: writeComposition, savePackage: savePackage };
}());

if (typeof app !== "undefined" && typeof Window !== "undefined") ChoronoAfterEffectsBridge.run(app);
