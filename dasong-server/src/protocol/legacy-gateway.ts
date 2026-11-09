import crypto from 'node:crypto';
import fs from 'node:fs';

export type LegacyReplay = {response: Buffer; contentType?: string};

export class LegacyGateway {
  private readonly replays = new Map<string, LegacyReplay>();

  constructor(replayFile?: string) {
    if (!replayFile || !fs.existsSync(replayFile)) return;
    for (const line of fs.readFileSync(replayFile, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const item = JSON.parse(line) as {requestSha256: string; responseBase64: string; contentType?: string};
      if (!/^[a-f0-9]{64}$/.test(item.requestSha256)) throw new Error('invalid legacy replay request digest');
      this.replays.set(item.requestSha256, {response: Buffer.from(item.responseBase64, 'base64'), contentType: item.contentType});
    }
  }

  respond(body: Buffer) {
    const requestSha256 = crypto.createHash('sha256').update(body).digest('hex');
    const replay = this.replays.get(requestSha256);
    return replay
      ? {status: 200, replay: 'hit' as const, requestSha256, body: replay.response, contentType: replay.contentType || 'application/octet-stream'}
      : {status: 204, replay: 'miss' as const, requestSha256, body: Buffer.alloc(0), contentType: 'application/octet-stream'};
  }
}
