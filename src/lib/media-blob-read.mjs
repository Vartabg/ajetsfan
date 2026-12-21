const MAX_MEDIA_BLOB_BYTES = 2_000_000;
const strongETag = (value) => typeof value === 'string' && /^"[\x21\x23-\x7e\x80-\xff]*"$/.test(value);

function fetchRecord(pathname, sdkGet, ifNoneMatch) {
  return sdkGet(pathname, { access: 'private', useCache: false, ...(ifNoneMatch ? { ifNoneMatch } : {}),
    headers: { 'Accept-Encoding': 'identity' }, abortSignal: AbortSignal.timeout(8_000) });
}

/** Read the body and its CAS token together; compressed delivery can weaken an ETag. */
async function decodeRecord(result) {
  if (!result) return null;
  if (result.statusCode !== 200 || !result.blob || result.blob.size > MAX_MEDIA_BLOB_BYTES
    || !strongETag(result.blob.etag)) throw new Error('Invalid media storage response');
  const text = await new Response(result.stream).text();
  if (Buffer.byteLength(text, 'utf8') > MAX_MEDIA_BLOB_BYTES) throw new Error('Invalid media storage response');
  let value;
  try { value = JSON.parse(text); }
  catch { throw new Error('Invalid media storage response'); }
  return { value, etag: result.blob.etag };
}

/** Publication and lease reads always require a complete response. */
export async function readMediaBlobRecord(pathname, sdkGet) {
  return decodeRecord(await fetchRecord(pathname, sdkGet));
}

/** Reader only. A 304 can reuse exactly the validated version requested. */
export async function readEditionBlobRecord(pathname, sdkGet, etag) {
  const condition = strongETag(etag) ? etag : undefined;
  const result = await fetchRecord(pathname, sdkGet, condition);
  if (result?.statusCode !== 304) return decodeRecord(result);
  if (condition && (!result.blob?.etag || result.blob.etag === condition)) return 'unchanged';
  return readMediaBlobRecord(pathname, sdkGet);
}
