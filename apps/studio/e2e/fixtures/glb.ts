/**
 * A unit cube as a binary glTF (GLB), coloured by its material: what a fake worker uploads for a 3D run, so the
 * viewer loads a real file.
 */

const FLOAT = 5126
const UNSIGNED_SHORT = 5123

const pad = (bytes: Buffer, fill: number): Buffer =>
  bytes.length % 4 === 0
    ? bytes
    : Buffer.concat([bytes, Buffer.alloc(4 - (bytes.length % 4), fill)])

export const cubeGlb = (colour: readonly [number, number, number, number]): Buffer => {
  const corners = [
    [-0.5, -0.5, 0.5],
    [0.5, -0.5, 0.5],
    [0.5, 0.5, 0.5],
    [-0.5, 0.5, 0.5],
    [-0.5, -0.5, -0.5],
    [0.5, -0.5, -0.5],
    [0.5, 0.5, -0.5],
    [-0.5, 0.5, -0.5],
  ]
  const faces = [
    [0, 1, 2, 0, 2, 3],
    [5, 4, 7, 5, 7, 6],
    [4, 0, 3, 4, 3, 7],
    [1, 5, 6, 1, 6, 2],
    [3, 2, 6, 3, 6, 7],
    [4, 5, 1, 4, 1, 0],
  ].flat()
  const positions = Buffer.from(new Float32Array(corners.flat()).buffer)
  const indices = pad(Buffer.from(new Uint16Array(faces).buffer), 0)
  const bin = Buffer.concat([positions, indices])
  const json = {
    asset: { version: '2.0', generator: 'studio e2e' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: colour, metallicFactor: 0 } }],
    accessors: [
      {
        bufferView: 0,
        componentType: FLOAT,
        count: corners.length,
        type: 'VEC3',
        min: [-0.5, -0.5, -0.5],
        max: [0.5, 0.5, 0.5],
      },
      { bufferView: 1, componentType: UNSIGNED_SHORT, count: faces.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.length },
      { buffer: 0, byteOffset: positions.length, byteLength: faces.length * 2 },
    ],
    buffers: [{ byteLength: bin.length }],
  }
  const jsonChunk = pad(Buffer.from(JSON.stringify(json)), 0x20)
  const header = Buffer.alloc(12)
  const total = 12 + 8 + jsonChunk.length + 8 + bin.length
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)
  const chunk = (data: Buffer, type: number) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(data.length, 0)
    head.writeUInt32LE(type, 4)
    return Buffer.concat([head, data])
  }
  return Buffer.concat([header, chunk(jsonChunk, 0x4e4f534a), chunk(bin, 0x004e4942)])
}
