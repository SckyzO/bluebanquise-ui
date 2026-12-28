import { unsignedSilence } from '../../src/data/silences';
import type { AmSilenceV2 } from '../../src/data/wire';
import { isObject, UnreadableAnswer } from './unreadable';

/** One silence of the answer, with what the cut reads in it checked. */
function silenceOf(value: unknown): AmSilenceV2 {
  if (!isObject(value)) throw new UnreadableAnswer('a silence is not an object');
  const { status, matchers } = value;
  if (!isObject(status)) throw new UnreadableAnswer('status of a silence');
  if (!Array.isArray(matchers) || !matchers.every(isObject)) {
    throw new UnreadableAnswer('matchers of a silence');
  }
  return value as unknown as AmSilenceV2;
}

/**
 * Alertmanager's silences without what their authors typed, nor who they are. Throws when any of it
 * cannot be read: nothing goes out unchecked.
 */
export async function cutSilences(body: AsyncIterable<Uint8Array> | Uint8Array[]): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) chunks.push(chunk);
  const answer: unknown = JSON.parse(Buffer.concat(chunks).toString());
  if (!Array.isArray(answer)) throw new UnreadableAnswer('it is not a list');
  return Buffer.from(JSON.stringify(answer.map((item) => unsignedSilence(silenceOf(item)))));
}
