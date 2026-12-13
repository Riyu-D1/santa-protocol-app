import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvitePageView } from "./invite-view";

const baseGame = {
  code: "AB12",
  name: "Flat four",
  playerCount: 4,
  mock: false
};

describe("InvitePageView", () => {
  it("renders the one-tap action for an open game without overpromising auto-open", () => {
    const html = renderToStaticMarkup(
      <InvitePageView
        game={{ ...baseGame, state: "OPEN" }}
        joinOpen
        smsHref="sms:+447700900123?&body=JOIN%20AB12"
        maskedNumber="+44 •••• •• 123"
        contactHref="/api/contact.vcf"
        avatarUrl={null}
      />
    );

    expect(html).toContain('data-testid="join-sms-link"');
    expect(html).toContain("Text JOIN to Santa");
    expect(html).toContain("Santa tries to open your messages automatically");
    expect(html).not.toContain("Messages opens automatically after this page loads");
    expect(html).toContain('data-testid="save-contact-link"');
    expect(html).toContain("+44 •••• •• 123");
  });

  it("does not offer JOIN once the game is locked", () => {
    const html = renderToStaticMarkup(
      <InvitePageView
        game={{ ...baseGame, state: "DRAWN" }}
        joinOpen={false}
        smsHref={null}
        maskedNumber={null}
        contactHref="/api/contact.vcf"
        avatarUrl={null}
      />
    );

    expect(html).not.toContain('data-testid="join-sms-link"');
    expect(html).toContain("This game has already started, so joining is closed.");
    expect(html).not.toContain("Santa line unavailable");
    expect(html).not.toContain("automatically");
  });

  it("does not render a dead contact link when no Santa line is configured", () => {
    const html = renderToStaticMarkup(
      <InvitePageView
        game={{ ...baseGame, state: "CANCELLED" }}
        joinOpen={false}
        smsHref={null}
        maskedNumber={null}
        contactHref={null}
        avatarUrl={null}
      />
    );

    expect(html).not.toContain('data-testid="save-contact-link"');
    expect(html).toContain("This game has already started, so joining is closed.");
  });
});
