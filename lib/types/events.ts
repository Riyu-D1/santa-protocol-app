export interface EventMedia {
  url: string;
  mime: string;
  kind: string;
}

export interface PlayerJoinedEvent {
  type: "player.joined";
  game_id: string;
  player_id: string;
}

export interface PlayerDmEvent {
  type: "player.dm";
  game_id: string;
  player_id: string;
  chat_id: string;
  text: string;
  media: EventMedia[];
}

export interface GroupMessageEvent {
  type: "group.message";
  game_id: string;
  chat_id: string;
  sender_player_id: string;
  text: string;
}

export interface PollVoteEvent {
  type: "poll.vote";
  game_id: string;
  poll_id: string;
  option_id: string;
  player_id: string;
  op: "add" | "remove";
}

export interface GameLockedEvent {
  type: "game.locked";
  game_id: string;
}

export interface GameDrawnEvent {
  type: "game.drawn";
  game_id: string;
}

export interface WishUpdatedEvent {
  type: "wish.updated";
  game_id: string;
  player_id: string;
}

export interface PaymentSucceededEvent {
  type: "payment.succeeded";
  game_id: string;
  player_id: string;
  payment_id: string;
}

export interface GameReadyToRevealEvent {
  type: "game.ready_to_reveal";
  game_id: string;
}

export interface GameRevealedEvent {
  type: "game.revealed";
  game_id: string;
}

export type InternalEvent =
  | PlayerJoinedEvent
  | PlayerDmEvent
  | GroupMessageEvent
  | PollVoteEvent
  | GameLockedEvent
  | GameDrawnEvent
  | WishUpdatedEvent
  | PaymentSucceededEvent
  | GameReadyToRevealEvent
  | GameRevealedEvent;
