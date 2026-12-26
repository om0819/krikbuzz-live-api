
import { EventEmitter } from "node:events";

export type ChatMessageEvent = {
  type: "chat";
  id: string;
  matchId: string;
  user: {
    id: string;
    name: string;
  };
  text: string;
  createdAt: string;
};

class ChatBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(0);
  }

  publish(message: ChatMessageEvent): void {
    this.emit("chat", message);
  }
}

export const chatBus = new ChatBus();
