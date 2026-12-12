/**
 * Isolated fake messaging provider for integration tests and local dev.
 *
 * This mirrors the target provider interface from the public-v1 plan
 * (lib/messaging/provider.ts: sendDirect, createGroup, sendGroup, sendPoll,
 * verifyWebhook, parseInbound). It is deliberately self-contained: it does
 * not import any application code, so it can be wired to the real adapter
 * once `lib/messaging` lands, and nothing here can ever reach a real phone.
 *
 * Inbound texts are injected with `inject()` (the test-side equivalent of the
 * fake provider's HTTP inbox) and every outbound message is recorded in
 * `sent` for assertions.
 */

export type Phone = string;

export type InboundEvent = {
  id: string;
  eventType: "message.received";
  from: Phone;
  to: Phone;
  /** Group thread label when the text arrived in a group chat, else null. */
  groupId: string | null;
  text: string;
  receivedAt: number;
};

export type SentMessage = {
  kind: "direct" | "group" | "poll";
  to: Phone | Phone[];
  groupId?: string;
  text: string;
  options?: string[];
  at: number;
};

export type Group = {
  id: string;
  label: string;
  members: Phone[];
};

export class FakeProvider {
  readonly name = "fake";
  readonly number: Phone;
  readonly sent: SentMessage[] = [];
  readonly groups = new Map<string, Group>();
  /** Numbers that have texted STOP; sending to them throws. */
  readonly optedOut = new Set<Phone>();

  private eventCounter = 0;
  private groupCounter = 0;
  /** Latency in milliseconds recorded per inject() call, for load reporting. */
  readonly inboundLatencies: number[] = [];

  constructor(number: Phone = "+15550001234") {
    this.number = number;
  }

  /** Record an outbound direct message. */
  async sendDirect(to: Phone, text: string): Promise<void> {
    this.assertNotOptedOut(to);
    this.sent.push({ kind: "direct", to, text, at: Date.now() });
  }

  async createGroup(label: string, members: Phone[]): Promise<Group> {
    const group: Group = { id: `grp_${++this.groupCounter}`, label, members: [...members] };
    this.groups.set(group.id, group);
    return group;
  }

  async sendGroup(groupId: string, text: string): Promise<void> {
    const group = this.groups.get(groupId);
    if (!group) throw new Error(`fake provider: unknown group ${groupId}`);
    this.sent.push({ kind: "group", to: group.members, groupId, text, at: Date.now() });
  }

  /**
   * Send a poll. Providers without native polls fall back to numbered text
   * options, which is what this fake records.
   */
  async sendPoll(groupId: string, question: string, options: string[]): Promise<void> {
    const group = this.groups.get(groupId);
    if (!group) throw new Error(`fake provider: unknown group ${groupId}`);
    const text = `${question}\n${options.map((o, i) => `${i + 1}. ${o}`).join("\n")}`;
    this.sent.push({ kind: "poll", to: group.members, groupId, text, options, at: Date.now() });
  }

  /** Normalise a raw injected text into the shared inbound event shape. */
  parseInbound(raw: { from: Phone; text: string; groupId?: string | null }): InboundEvent {
    return {
      id: `evt_${++this.eventCounter}`,
      eventType: "message.received",
      from: raw.from,
      to: this.number,
      groupId: raw.groupId ?? null,
      text: raw.text,
      receivedAt: Date.now()
    };
  }

  /** Test harnesses are in-memory, so verification is a fixed shared secret check. */
  verifyWebhook(secret: string | undefined): boolean {
    return secret === "fake-secret";
  }

  /**
   * Inject an inbound text as if a phone sent it, and time how long the
   * handler takes. Returns the handler's result for assertions.
   */
  async inject<T>(
    raw: { from: Phone; text: string; groupId?: string | null },
    handle: (event: InboundEvent) => Promise<T> | T
  ): Promise<T> {
    const event = this.parseInbound(raw);
    const start = performance.now();
    const result = await handle(event);
    this.inboundLatencies.push(performance.now() - start);
    return result;
  }

  /** Convenience for assertions: all messages sent to a given phone. */
  messagesTo(phone: Phone): SentMessage[] {
    return this.sent.filter((m) => (Array.isArray(m.to) ? m.to.includes(phone) : m.to === phone));
  }

  private assertNotOptedOut(to: Phone | Phone[]): void {
    const list = Array.isArray(to) ? to : [to];
    for (const phone of list) {
      if (this.optedOut.has(phone)) throw new Error(`fake provider: ${phone} has opted out`);
    }
  }
}
