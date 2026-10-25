export type JsonBodyResult = { value: unknown } | { error: "INVALID_JSON" | "BODY_TOO_LARGE" };

export async function readJsonBody(request: Request, maxBytes: number): Promise<JsonBodyResult> {
  if (!request.body) return { error: "INVALID_JSON" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { error: "BODY_TOO_LARGE" };
      }
      chunks.push(value);
    }
  } catch { return { error: "INVALID_JSON" }; }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return { value: JSON.parse(new TextDecoder().decode(bytes)) as unknown }; }
  catch { return { error: "INVALID_JSON" }; }
}
