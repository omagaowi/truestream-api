import { Socket, BroadcastOperator } from "socket.io";

export async function safeEmit(
  target: Socket | BroadcastOperator<any, any>,
  event: string,
  payload: any,
  retries = 3,
  timeout = 5000
): Promise<void> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      if ("emitWithAck" in target) {
        await (target as Socket).timeout(timeout).emitWithAck(event, payload);
      } else {
        (target as BroadcastOperator<any, any>).emit(event, payload);
      }
      return;
    } catch (err) {
      if (attempt === retries) throw err;
      // small backoff before retry
      await new Promise((res) => setTimeout(res, 500 * attempt));
    }
  }
}
