'use strict';

const sortBinCount = 65536;
let centers, depths, bins;

function readGaussianPly(buffer, textureLimit) {
  const headerText = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 65536)));
  const end = /^end_header\r?\n/m.exec(headerText);
  if (!end) throw Error('Missing or oversized PLY header.');
  const header = headerText.slice(0, end.index + end[0].length);
  const dataStart = header.length;
  const lines = header.trim().split(/\r?\n/);
  if (lines[0] !== 'ply' || !lines.includes('format binary_little_endian 1.0'))
    throw Error('Expected a binary little-endian 3DGS PLY.');

  let count = 0, vertex = false, seenVertex = false, stride = 0;
  const properties = new Map();
  const sizes = {char:1, uchar:1, int8:1, uint8:1, short:2, ushort:2, int16:2, uint16:2,
    int:4, uint:4, int32:4, uint32:4, float:4, float32:4, double:8, float64:8};
  for (const line of lines) {
    const [key, type, name] = line.trim().split(/\s+/);
    if (key === 'element') {
      if (!seenVertex && type !== 'vertex') throw Error('Expected the vertex element first.');
      vertex = type === 'vertex';
      if (vertex) {
        if (seenVertex) throw Error('Duplicate vertex element.');
        seenVertex = true;
        count = Number(name);
      }
    }
    if (key === 'property' && vertex) {
      const size = Object.hasOwn(sizes, type) ? sizes[type] : 0;
      if (!size || properties.has(name)) throw Error('Unsupported PLY vertex property: ' + line);
      properties.set(name, {offset:stride, type});
      stride += size;
    }
  }
  if (!Number.isSafeInteger(count) || count < 1 || !stride || count > Math.floor((buffer.byteLength-dataStart)/stride))
    throw Error('Invalid vertex count or truncated PLY.');

  const fields = names => names.map(name => {
    const field = properties.get(name);
    if (!field || !['float','float32'].includes(field.type))
      throw Error('Missing float vertex property: ' + name);
    return field.offset;
  });
  const position = fields(['x','y','z']);
  const scales = fields(['scale_0','scale_1','scale_2']);
  const rotation = fields(['rot_1','rot_2','rot_3','rot_0']); // PLY stores w,x,y,z.
  const [opacity] = fields(['opacity']);
  const dc = fields(['f_dc_0','f_dc_1','f_dc_2']);
  const restCount = [...properties.keys()].filter(name => name.startsWith('f_rest_')).length;
  const degree = [0,9,24,45].indexOf(restCount);
  if (degree < 0) throw Error('Unsupported spherical-harmonic coefficient count: ' + restCount);
  const rest = fields(Array.from({length:restCount}, (_, i) => 'f_rest_' + i));
  const coefficients = (degree+1)**2;
  const texels = 3 + coefficients;
  const width = Math.min(2048, textureLimit);
  const height = Math.ceil(count * texels / width);
  if (height > textureLimit) throw Error('This model exceeds the GPU texture-size limit.');

  const packed = new Float32Array(width * height * 4);
  centers = new Float32Array(count * 3);
  depths = new Float64Array(count);
  bins = new Uint32Array(count);
  const indices = new Float32Array(count);
  const data = new DataView(buffer, dataStart);
  let validCount = 0;
  for (let i=0; i<count; i++) {
    const row = i * stride, dest = i * texels * 4;
    const read = offset => data.getFloat32(row+offset, true);
    const alpha = 1/(1+Math.exp(-read(opacity)));
    const quat = rotation.map(read);
    const norm = Math.hypot(...quat);
    let valid = norm > 0 && Number.isFinite(norm) && Number.isFinite(alpha);
    for (let axis=0; axis<3; axis++) {
      const center = read(position[axis]), scale = Math.fround(Math.exp(read(scales[axis])));
      valid &&= Number.isFinite(center) && Number.isFinite(scale) && scale > 0;
      centers[i*3+axis] = packed[dest+axis] = Number.isFinite(center) ? center : 0;
      packed[dest+4+axis] = Number.isFinite(scale) ? scale : 0;
      const baseColor = read(dc[axis]);
      valid &&= Number.isFinite(baseColor);
      packed[dest+12+axis] = baseColor;
      for (let k=0; k<coefficients-1; k++) {
        const coefficient = read(rest[axis*(coefficients-1)+k]);
        valid &&= Number.isFinite(coefficient);
        packed[dest+16+4*k+axis] = coefficient;
      }
    }
    packed[dest+3] = valid ? alpha : 0;
    if (valid) {
      packed.set(quat.map(value => value/norm), dest+8);
      validCount++;
    }
    indices[i] = i;
  }
  if (!validCount) throw Error('The PLY has no valid Gaussians.');
  return {packed, width, height, texels, degree, indices};
}

function sortBackToFront([x,y,z]) {
  let min = Infinity, max = -Infinity;
  for (let i=0; i<depths.length; i++) {
    const j = i*3;
    const depth = depths[i] = x*centers[j]+y*centers[j+1]+z*centers[j+2];
    min = Math.min(min, depth);
    max = Math.max(max, depth);
  }
  // Camera-space z increases toward the viewer. Prefix sums produce a stable far-to-near order.
  const counts = new Uint32Array(sortBinCount);
  const scale = max > min ? (sortBinCount-1)/(max-min) : 0;
  for (let i=0; i<depths.length; i++) {
    const bin = bins[i] = Math.min(sortBinCount-1, Math.floor((depths[i]-min)*scale));
    counts[bin]++;
  }
  for (let i=1; i<counts.length; i++) counts[i] += counts[i-1];
  const order = new Float32Array(depths.length);
  for (let i=order.length-1; i>=0; i--) order[--counts[bins[i]]] = i;
  return order;
}

self.onmessage = async ({data}) => {
  try {
    if (data.file) {
      const model = readGaussianPly(await data.file.arrayBuffer(), data.textureLimit);
      self.postMessage({model}, [model.packed.buffer, model.indices.buffer]);
    } else {
      const order = sortBackToFront(data.direction);
      self.postMessage({order}, [order.buffer]);
    }
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
