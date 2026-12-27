// The raw-deflate inflater readWorkbook (shared/xlsx.js) needs in a window.
export const inflateRaw = async (bytes) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
