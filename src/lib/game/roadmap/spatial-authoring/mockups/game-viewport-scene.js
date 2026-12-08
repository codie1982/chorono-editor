/* Procedural illustrations for the viewport design mock. */
(() => {
  'use strict';

  const blue = '#77b9ff';
  const wood = '#ad7950';
  const paleWood = '#ca9767';
  const ink = '#172434';
  const doorParts = ['Frame', 'Leaf', 'Handle'];

  /** Draw a closed filled shape or a line in viewport pixels. */
  function path(ctx, points, { fill, stroke, width = 1, closed = true, dash = [] } = {}) {
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (closed) ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** Draw a small label with a solid backing for contrast on the grid. */
  function label(ctx, text, x, y, color = blue) {
    ctx.font = '600 10px system-ui, sans-serif';
    const width = ctx.measureText(text).width + 16;
    ctx.fillStyle = '#14273e';
    ctx.strokeStyle = '#32577a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, x + 8, y + 14);
  }

  /** Draw one transform arrow, including a 2D screen-space arrowhead. */
  function arrow(ctx, from, to, color) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    path(ctx, [from, to], { stroke: color, width: 2, closed: false });
    const tip = side => [to[0] - 8 * Math.cos(angle + side), to[1] - 8 * Math.sin(angle + side)];
    path(ctx, [to, tip(.48), tip(-.48)], { fill: color });
  }

  /** Paint the projected hand-to-grip sample in CSS pixels with the simulation's reach result. */
  function handSample(ctx, grip, hand, distance, threshold, labelOnLeft = false) {
    const color = distance <= threshold ? '#8ce8bb' : '#ffd1a2';
    path(ctx, [grip, hand], { stroke: color, closed: false, width: 1.6, dash: [4, 4] });
    ctx.beginPath();
    ctx.arc(grip[0], grip[1], 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffdc99';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.save();
    ctx.translate(hand[0], hand[1]);
    path(ctx, [[-4, 5], [-7, 1], [-6, -2], [-3, 0], [-3, -7], [-1, -8], [0, -3],
      [2, -5], [4, -3], [6, -2], [6, 2], [3, 6], [3, 9], [-4, 9]], { fill: '#172635', stroke: color, width: 1.25 });
    label(ctx, 'El · ' + Number(distance.toFixed(1)) + ' u', labelOnLeft ? -70 : 10, -11, color);
    ctx.restore();
  }

  /** Mark the authored Grip socket over the painted geometry, including a closed leaf. */
  function markGrip(ctx, [x, y]) {
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcf8b';
    ctx.fill();
    ctx.strokeStyle = '#402b1c';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  /** Translate the selected operation draft into footprint offsets. */
  function previewOffsets({ profile, tool, draft, count = 3, spacing, direction, mirrorAxis, mirrorPivot }) {
    if (!draft) return [];
    const rawSpacing = Number(spacing);
    const distance = Number.isFinite(rawSpacing) && rawSpacing > 0
      ? rawSpacing / (profile === '3d' ? 1 : 52)
      : 2.35;
    switch (String(tool).toLowerCase()) {
      case 'clone': return [{ x: distance, z: 0 }];
      case 'array': {
        return Array.from({ length: Math.max(0, Math.min(5, Math.floor(count) - 1)) }, (_, index) => {
          const delta = distance * (index + 1);
          if (direction === 'Y' && profile === '3d') return { x: 0, y: delta, z: 0 };
          if (direction === 'Z' || direction === 'Y') return { x: 0, z: delta };
          return { x: delta, z: 0 };
        });
      }
      case 'mirror': {
        const local = mirrorPivot !== 'world';
        if (profile === '3d' && /^y$/i.test(mirrorAxis)) return [{ x: 0, y: local ? 4.8 : 0, z: 0, mirror: 'y' }];
        return /^(y|z)$/i.test(mirrorAxis) ? [{ x: 0, z: local ? 2.15 : 0, mirror: 'z' }] : [{ x: local ? 2.6 : 0, z: 0, mirror: 'x' }];
      }
      default: return [];
    }
  }

  /** Frame the source and every previewed placement together for design review. */
  function previewFrame(offsets) {
    const extents = ['x', 'y', 'z'].map(axis => Math.max(0, ...offsets.map(offset => offset[axis] ?? 0)));
    return { center: extents.map(extent => extent * .43), zoom: 1 / (1 + Math.hypot(...extents) * .13) };
  }

  /** Draw requested parts in planar view and return the Grip centre in actor pixels. */
  function planarDoor(ctx, x, y, { ghost = false, selected = !ghost, mirror = false, colliders = false,
    angle = Math.PI * .16, parts = doorParts, hinge = 'left' } = {}) {
    if (!parts.length) return null;
    ctx.save();
    ctx.translate(x, y);
    if (mirror) ctx.scale(mirror === 'x' ? -1 : 1, mirror === 'z' ? -1 : 1);
    const side = hinge === 'right' ? -1 : 1;
    ctx.scale(side, 1);
    const tint = ghost ? 'rgba(69, 134, 202, .24)' : wood;
    const edge = ghost ? '#598cd5' : '#dfb98b';
    const dash = ghost ? [4, 5] : [];
    const rectangle = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    if (selected) {
      path(ctx, rectangle(-105, -45, 210, 132), { fill: 'rgba(91, 157, 240, .035)', stroke: '#629aff', dash: [4, 5] });
      if (parts.includes('Leaf')) {
        ctx.beginPath();
        ctx.arc(-77, 0, 154, 0, angle, angle < 0);
        ctx.strokeStyle = '#355e87';
        ctx.setLineDash([3, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        path(ctx, [[-78, 0], [77, 0]], { stroke: '#486787', closed: false, dash: [4, 4] });
      }
    }
    if (parts.includes('Frame')) [-94, 77].forEach(left => {
      path(ctx, rectangle(left + 4, -11, 21, 35), { fill: 'rgba(3, 9, 17, .5)' });
      path(ctx, rectangle(left, -16, 17, 33), { fill: tint, stroke: edge, dash });
      if (colliders) path(ctx, rectangle(left - 3, -19, 23, 39), { stroke: '#80c9a6', dash: [3, 4] });
    });
    ctx.save();
    ctx.translate(-77, 0);
    ctx.rotate(angle);
    if (parts.includes('Leaf')) {
      path(ctx, rectangle(2, -3, 152, 17), { fill: 'rgba(5, 11, 19, .55)' });
      path(ctx, rectangle(0, -6, 154, 12), { fill: ghost ? tint : paleWood, stroke: edge, dash });
      if (!ghost) path(ctx, [[6, -2], [147, -2]], { stroke: '#edc9a1', closed: false });
    }
    if (!ghost && parts.includes('Handle')) path(ctx, [[145, 6], [145, 16], [154, 16]], { stroke: '#f9d090', width: 3, closed: false });
    ctx.restore();
    if (selected && parts.includes('Leaf')) {
      arrow(ctx, [-77, 0], [-26, 0], '#f0817d');
      arrow(ctx, [-77, 0], [-77, 51], '#70d5ac');
      ctx.fillStyle = '#edf7ff';
      ctx.fillRect(-80, -3, 6, 6);
    }
    ctx.restore();
    return parts.includes('Handle') ? [side * (-77 + 154 * Math.cos(angle) - 16 * Math.sin(angle)),
      154 * Math.sin(angle) + 16 * Math.cos(angle)] : null;
  }

  /** Render the 2D workspace illustration with a centred architectural detail. */
  function planarScene(ctx, width, height, state) {
    const offsets = previewOffsets(state);
    const frame = previewFrame(offsets);
    const composition = state.compositionFit;
    const scale = Math.min(width / 710, height / 490,
      composition ? composition.width / 244 : Infinity,
      composition ? composition.height / 230 : Infinity) * frame.zoom;
    ctx.translate(width * (composition ? .5 : .54) - frame.center[0] * 52 * scale, height * .50 - frame.center[2] * 54 * scale);
    ctx.scale(scale, scale);
    if (state.showGrid !== false) {
      const halfW = width / scale * .65;
      const halfH = height / scale * .6;
      for (let x = -Math.ceil(halfW / 16) * 16; x <= halfW; x += 16) {
        path(ctx, [[x, -halfH], [x, halfH]], { stroke: x % 80 ? '#18273a' : '#233952', closed: false });
      }
      for (let y = -Math.ceil(halfH / 16) * 16; y <= halfH; y += 16) {
        path(ctx, [[-halfW, y], [halfW, y]], { stroke: y % 80 ? '#18273a' : '#233952', closed: false });
      }
    }
    if (!state.onlyDoor) {
      path(ctx, [[-244, -114], [208, -114], [232, -90], [232, 147], [-244, 147]], { fill: '#17283a', stroke: '#2c4560' });
      for (let x = -224; x <= 192; x += 32) {
        path(ctx, [[x, -113], [x, 146]], { stroke: '#1f3248', closed: false });
      }
      for (let y = -92; y < 146; y += 32) {
        path(ctx, [[-243, y], [231, y]], { stroke: '#1f3248', closed: false });
      }
      path(ctx, [[-244, -13], [-96, -13], [-96, 15], [-244, 15]], { fill: '#344e69', stroke: '#577b9a' });
      path(ctx, [[95, -13], [232, -13], [232, 15], [95, 15]], { fill: '#344e69', stroke: '#577b9a' });
      path(ctx, [[-212, 69], [-164, 69], [-164, 110], [-212, 110]], { fill: '#354e68', stroke: '#6286a8' });
      ctx.beginPath();
      ctx.arc(155, -57, 19, 0, Math.PI * 2);
      ctx.fillStyle = '#304b66';
      ctx.strokeStyle = '#607e9e';
      ctx.fill();
      ctx.stroke();
    }
    offsets.forEach(offset => planarDoor(ctx, offset.x * 52, offset.z * 54, {
      ghost: !state.placed, selected: false, mirror: offset.mirror, parts: state.parts, hinge: state.hinge,
    }));
    if (!state.placed && offsets.some(offset => offset.mirror)) {
      const [{ x, z, mirror }] = offsets;
      const line = mirror === 'x' ? [[x * 26, -142], [x * 26, 142]] : [[-213, z * 27], [213, z * 27]];
      path(ctx, line, { stroke: '#a4a2fb', closed: false, dash: [6, 6] });
    }
    const grip = planarDoor(ctx, 0, 0, {
      colliders: state.showColliders, angle: state.doorAngle, parts: state.parts, hinge: state.hinge,
      selected: !state.onlyDoor || Boolean(state.showHinge),
    });
    if (state.parts.length) label(ctx, 'Door Assembly', -105, -78);
    if (state.showHinge && state.parts.includes('Leaf')) {
      const pivot = state.hinge === 'right' ? 77 : -77;
      ctx.save();
      ctx.translate(pivot, 0);
      ctx.scale(1 / scale, 1 / scale);
      label(ctx, 'Menteşe · ' + (pivot < 0 ? 'Sol' : 'Sağ'), -27, -33, '#ffcf8b');
      ctx.restore();
    }
    if (grip && (state.showHand || state.onlyDoor)) {
      ctx.save();
      ctx.translate(...grip);
      ctx.scale(1 / scale, 1 / scale);
      const offset = Math.min(200, state.handDistance) * scale;
      if (state.showHand) handSample(ctx, [0, 0], [offset * .8, -offset * .6], state.handDistance, state.reachDistance);
      else markGrip(ctx, [0, 0]);
      ctx.restore();
    }
    (state.extraShapes || []).slice(-5).forEach((shape, index) => {
      const x = -112 + index * 53;
      const y = 119;
      const fill = '#35689f';
      if (/^line$/i.test(shape)) {
        path(ctx, [[x - 12, y + 10], [x + 12, y - 10]], { stroke: blue, width: 2, closed: false });
        return;
      }
      if (/polygon/i.test(shape)) {
        const points = Array.from({ length: 6 }, (_, i) => [x + 14 * Math.cos(i * Math.PI / 3), y + 14 * Math.sin(i * Math.PI / 3)]);
        path(ctx, points, { fill, stroke: blue });
        return;
      }
      ctx.beginPath();
      if (/ellipse|circle|sphere|oval/i.test(shape)) ctx.ellipse(x, y, 14, 10, 0, 0, Math.PI * 2);
      else ctx.rect(x - 13, y - 12, 26, 24);
      ctx.fillStyle = fill;
      ctx.strokeStyle = blue;
      ctx.fill();
      ctx.stroke();
    });
  }

  /** Compute camera-space coordinates for a perspective or isometric camera. */
  function cameraFor(width, height, isometric, { center, zoom }) {
    const camera = (isometric ? [7, 6, 8] : [4.4, 3.45, 7.2]).map((value, axis) => value / zoom + center[axis]);
    const target = [0, 1.05, 0].map((value, axis) => value + center[axis]);
    const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
    const subtract = (a, b) => a.map((value, index) => value - b[index]);
    const normalized = vector => vector.map(value => value / Math.hypot(...vector));
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const forward = normalized(subtract(target, camera));
    const right = normalized(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const size = Math.min(width / 790, height / 485) * (isometric ? 96 * zoom : 870);
    return point => {
      const delta = subtract(point, camera);
      const depth = dot(delta, forward);
      const factor = isometric ? size : size / Math.max(.8, depth);
      return [width * .54 + dot(delta, right) * factor, height * .48 - dot(delta, up) * factor, depth];
    };
  }

  /** Produce the six shaded faces of a box, rotating about its local Y axis. */
  function box(scene, center, size, colors, { turn = 0, edge = '#21364c' } = {}) {
    const [x, y, z] = center;
    const [w, h, d] = size.map(value => value / 2);
    const c = Math.cos(turn), s = Math.sin(turn);
    const points = [[-w, -h, -d], [w, -h, -d], [w, h, -d], [-w, h, -d], [-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]]
      .map(([dx, dy, dz]) => [x + dx * c - dz * s, y + dy, z + dx * s + dz * c]);
    const sides = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 4, 7, 3], [1, 5, 6, 2], [3, 2, 6, 7], [0, 1, 5, 4]];
    sides.forEach((indices, index) => scene.push({ points: indices.map(i => points[i]), fill: colors[index % colors.length], edge }));
  }

  /** Produce a lit, faceted cylindrical prop on the work plane. */
  function cylinder(scene, x, z, radius, height, ghost = false) {
    const sideColors = ['#46769d', '#4d82a8', '#507fa0', '#456d8e', '#355572', '#2f4964', '#304a65', '#365775', '#3c6282', '#416e91', '#49789e', '#4e7fa3'];
    const ring = Array.from({ length: 12 }, (_, i) => {
      const angle = i * Math.PI / 6;
      return [x + Math.cos(angle) * radius, height, z + Math.sin(angle) * radius];
    });
    const edge = ghost ? '#749ed8' : '#233c56';
    ring.forEach((top, i) => {
      const next = ring[(i + 1) % ring.length];
      scene.push({ points: [top, next, [next[0], 0, next[2]], [top[0], 0, top[2]]], fill: ghost ? '#295481' : sideColors[i], edge });
    });
    scene.push({ points: ring, fill: ghost ? '#35658f' : '#688eab', edge });
  }

  /** Show the selected primitive type in the viewport's placement sample. */
  function spatialPrimitive(scene, shape, x, z, palette) {
    if (/cylinder|circle|ellipse/i.test(shape)) {
      cylinder(scene, x, z, .24, .44, true);
      return;
    }
    if (/sphere|cone|polygon/i.test(shape)) {
      const profile = /^sphere$/i.test(shape)
        ? [[0, 0], [.17, .07], [.23, .22], [.17, .38], [0, .44]]
        : /^cone$/i.test(shape) ? [[.23, 0], [0, .44]] : [[.23, 0], [.23, .1]];
      const sideCount = /^polygon$/i.test(shape) ? 6 : 12;
      const ring = (level, side) => {
        const [radius, y] = profile[level];
        const angle = Math.PI * 2 * side / sideCount;
        return [x + radius * Math.cos(angle), y, z + radius * Math.sin(angle)];
      };
      for (let level = 0; level < profile.length - 1; level++) {
        for (let side = 0; side < sideCount; side++) {
          scene.push({ points: [ring(level, side), ring(level, side + 1), ring(level + 1, side + 1), ring(level + 1, side)],
            fill: palette[side % palette.length], edge: '#456e9c' });
        }
      }
      return;
    }
    const size = /^plane$/i.test(shape) ? [.54, .025, .54] : /^line$/i.test(shape) ? [.54, .025, .028] : [.46, .44, .46];
    box(scene, [x, size[1] / 2, z], size, palette, { edge: blue });
  }

  /** Assemble requested parts in illustration metres, returning the moving Grip centre. */
  function spatialDoor(scene, offset, { ghost = false, angle = .58, parts = doorParts, hinge = 'left' } = {}) {
    if (!parts.length) return null;
    const firstFace = scene.length;
    const direction = (offset.mirror === 'x' ? -1 : 1) * (hinge === 'right' ? -1 : 1);
    const depthDirection = offset.mirror === 'z' ? -1 : 1;
    const x = offset.x || 0, y = offset.y || 0, z = offset.z || 0;
    const timber = ghost ? ['#233b5a', '#355d83', '#26486e', '#284a79', '#426c9b'] : ['#62452f', '#a77349', '#956441', '#845639', '#d6a677', '#5a3927'];
    const leaf = ghost ? timber : ['#77503a', '#bb8a5d', '#806043', '#a57246', '#e1b589', '#6b462f'];
    const edge = ghost ? '#5d88bb' : '#624631';
    if (parts.includes('Frame')) {
      [-.98, .98].forEach(side => box(scene, [x + side, 1.16, z], [.16, 2.32, .32], timber, { edge }));
      box(scene, [x, 2.34, z], [2.12, .17, .32], timber, { edge });
      box(scene, [x, .047, z], [2.1, .094, .36], timber, { edge });
    }
    const leafPoint = (distance, y, trim = 0) => [x + direction * (-.89 + Math.cos(angle) * distance - Math.sin(angle) * trim), y, z + depthDirection * (Math.sin(angle) * distance + Math.cos(angle) * trim)];
    const oriented = { turn: angle * direction * depthDirection, edge };
    if (parts.includes('Leaf')) {
      box(scene, leafPoint(.84, 1.14), [1.68, 2.13, .095], leaf, oriented);
      const inset = ghost ? timber : ['#9d6d4b', '#936440', '#b17a4b', '#ac7d56', '#cea074'];
      box(scene, leafPoint(.84, 1.42, .063), [1.24, 1.07, .034], inset, oriented);
      box(scene, leafPoint(.84, .53, .063), [1.24, .48, .034], inset, oriented);
    }
    if (parts.includes('Handle')) {
      const bronze = ghost ? timber : ['#98744f', '#e9be7b', '#b28b59', '#c8a166', '#ffcf95'];
      box(scene, leafPoint(1.46, 1.13, .08), [.11, .24, .045], bronze, oriented);
      box(scene, leafPoint(1.35, 1.15, .16), [.27, .047, .11], bronze, oriented);
    }
    if (y || offset.mirror === 'y') {
      scene.slice(firstFace).forEach(face => {
        face.points = face.points.map(([px, py, pz]) => [px, y + (offset.mirror === 'y' ? -py : py), pz]);
      });
    }
    return parts.includes('Handle') ? leafPoint(1.35, 1.15, .16) : null;
  }

  /** Draw the floor, model, transform axes and tool preview for 2.5D or 3D. */
  function spatialScene(ctx, width, height, state) {
    const iso = state.profile === '25d';
    const offsets = previewOffsets(state);
    const frame = previewFrame(offsets);
    const project = cameraFor(width, height, iso, { ...frame, zoom: state.onlyDoor ? frame.zoom * 1.26 : frame.zoom });
    const palette = ['#263d52', '#426382', '#35526e', '#2e4962', '#527996', '#1d3447'];
    const gridLine = (a, b, color) => path(ctx, [project(a), project(b)], { stroke: color, closed: false });
    const floor = [[-3.55, -.105, -2.4], [3.55, -.105, -2.4], [3.55, -.105, 2.7], [-3.55, -.105, 2.7]].map(project);
    path(ctx, floor, { fill: '#16283b', stroke: '#355471' });
    if (state.showGrid !== false) {
      for (let i = -10; i <= 10; i++) {
        gridLine([i * .72, -.09, -8], [i * .72, -.09, 6.3], i % 4 ? '#20364c' : '#2b4963');
        gridLine([-8, -.09, i * .72], [8, -.09, i * .72], i % 4 ? '#20364c' : '#2b4963');
      }
    }
    const scene = [];
    if (!state.onlyDoor) {
      box(scene, [-2.14, .23, -.75], [.85, .46, .83], palette);
      box(scene, [-2.45, .075, .97], [.66, .15, .76], palette);
      cylinder(scene, 2.15, -.64, .46, .81);
    }
    offsets.forEach(offset => spatialDoor(scene, offset, { ghost: !state.placed, parts: state.parts, hinge: state.hinge }));
    const grip = spatialDoor(scene, {}, { angle: state.doorAngle, parts: state.parts, hinge: state.hinge });
    (state.extraShapes || []).slice(-4).forEach((shape, index) => spatialPrimitive(scene, shape, -1.22 + index * .76, 2.27, palette));
    const faces = scene.map(face => {
      const points = face.points.map(project);
      return { ...face, points, depth: points.reduce((sum, point) => sum + point[2], 0) / points.length };
    });
    faces.sort((a, b) => b.depth - a.depth);
    faces.filter(face => face.points.every(point => point[2] > .95)).forEach(face => path(ctx, face.points, { fill: face.fill, stroke: face.edge }));
    const selection = [[-1.14, .005, -.23], [1.14, .005, -.23], [1.14, .005, 1.19], [-1.14, .005, 1.19]].map(project);
    if (state.parts.length) path(ctx, selection, { stroke: state.showColliders ? '#80c9a6' : '#6caff6', width: 1, dash: [4, 4] });
    if (!state.placed && offsets.some(offset => offset.mirror)) {
      const offset = offsets[0];
      const line = offset.mirror === 'x' ? [[offset.x / 2, .02, -3], [offset.x / 2, .02, 3]]
        : [[-3, offset.mirror === 'y' ? offset.y / 2 : .02, offset.z / 2], [3, offset.mirror === 'y' ? offset.y / 2 : .02, offset.z / 2]];
      path(ctx, line.map(project), { stroke: '#aa9ff2', dash: [5, 5], closed: false });
    }
    if (state.parts.includes('Leaf') && (!state.onlyDoor || state.showHinge)) {
      const side = state.hinge === 'right' ? -1 : 1;
      const x = -.89 * side;
      const pivot = project([x, .025, 0]);
      arrow(ctx, pivot, project([x + .78, .025, 0]), '#e38183');
      arrow(ctx, pivot, project([x, .76, 0]), '#79c9a7');
      arrow(ctx, pivot, project([x, .025, .77]), '#82aefe');
      ctx.fillStyle = '#e1efff';
      ctx.fillRect(pivot[0] - 2, pivot[1] - 2, 4, 4);
      if (state.showHinge) {
        const tip = project([x, 2.26, 0]);
        path(ctx, [pivot, tip], { stroke: '#ffcf8b', closed: false, width: 1.6, dash: [4, 4] });
        label(ctx, 'Menteşe · ' + (side > 0 ? 'Sol' : 'Sağ'), pivot[0] - 28, pivot[1] + 7, '#ffcf8b');
      }
    }
    if (state.parts.length) {
      const annotation = project([-1.03, 2.45, 0]);
      label(ctx, 'Door Assembly', annotation[0] - 31, annotation[1] - 29);
    }
    if (grip && state.showHand) {
      // Each illustration metre represents 100 authoring units. Cap the guide where it would exit the preview.
      const offset = Math.min(1.85, state.handDistance / 100);
      const hand = [grip[0] - .4 * offset, grip[1] + .16 * offset, grip[2] + .9 * offset];
      const projectedHand = project(hand);
      handSample(ctx, project(grip), projectedHand, state.handDistance, state.reachDistance, projectedHand[0] > width * .74);
    } else if (grip && state.onlyDoor) {
      markGrip(ctx, project(grip));
    }
  }

  /**
   * Paint the mock view at the screen's pixel density. Omitting parts retains the legacy scene.
   * An explicit part list supports an empty actor and hides backdrop props unless onlyDoor is false.
   * doorAngle is in radians, or leafAngle may set it in degrees. Distances are authoring units.
   */
  window.drawViewportScene = (canvas, state = {}) => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 2 || height < 2) return;
    const density = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(density, density);
    const background = ctx.createRadialGradient(width * .55, height * .45, 40, width * .55, height * .45, width * .66);
    background.addColorStop(0, '#152338');
    background.addColorStop(1, '#0b1421');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    const explicitParts = Array.isArray(state.parts);
    const preview = {
      ...state,
      parts: explicitParts ? state.parts : doorParts,
      onlyDoor: state.onlyDoor ?? explicitParts,
      doorAngle: Number.isFinite(state.leafAngle) ? state.leafAngle * Math.PI / 180 : state.doorAngle,
      handDistance: Number.isFinite(state.handDistance) ? Math.max(0, state.handDistance) : 0,
      reachDistance: Number.isFinite(state.reachDistance) ? Math.max(0, state.reachDistance) : 0,
    };
    if (state.profile === '2d' || !state.profile) planarScene(ctx, width, height, preview);
    else spatialScene(ctx, width, height, preview);
  };
})();
