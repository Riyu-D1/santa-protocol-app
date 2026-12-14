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
        qrDataUrl={null}
        maskedNumber="+44 •••• •• 123"
        contactHref="/api/contact.vcf"
        avatarUrl={null}
      />
    );

    expect(html).toContain('data-testid="join-sms-link"');
    expect(html).toContain("Text JOIN to Santa");
    expect(html).toContain("Santa tries to open Messages automatically");
    expect(html).not.toContain("Messages opens automatically after this page loads");
    expect(html).toContain('data-testid="save-contact-link"');
    expect(html).toContain("+44 •••• •• 123");
  });

  it("does not offer JOIN once the game is locked", () => {
    const html = renderToStaticMarkup(
      <InvitePageView
        game={{ ...baseGame, state: "LOCKED" }}
        joinOpen={false}
        smsHref={null}
        qrDataUrl={null}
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
        game={{ ...baseGame, state: "DRAFT" }}
        joinOpen={false}
        smsHref={null}
        qrDataUrl={null}
        maskedNumber={null}
        contactHref={null}
        avatarUrl={null}
      />
    );

    expect(html).not.toContain('data-testid="save-contact-link"');
    expect(html).toContain("This game is not open yet.");
  });
});

describe("InvitePageView QR", () => {
  it("renders the pre-filled JOIN QR when a QR data URL is provided", () => {
    const html = renderToStaticMarkup(
      <InvitePageView
        game={{ ...baseGame, state: "OPEN" }}
        joinOpen
        smsHref="sms:+447700900123?&body=JOIN%20AB12"
        qrDataUrl="data:image/png;base64,AAAA"
        maskedNumber="+44 •••• •• 123"
        contactHref="/api/contact.vcf"
        avatarUrl={null}
      />
    );

    expect(html).toContain('data-testid="join-qr"');
    expect(html).toContain("data:image/png;base64,AAAA");
    expect(html).toContain("JOIN AB12");
  });

  it("hides the QR block when no QR is available", () => {
    const html = renderToStaticMarkup(
      <InvitePageView
        game={{ ...baseGame, state: "OPEN" }}
        joinOpen
        smsHref="sms:+447700900123?&body=JOIN%20AB12"
        qrDataUrl={null}
        maskedNumber="+44 •••• •• 123"
        contactHref="/api/contact.vcf"
        avatarUrl={null}
      />
    );

    expect(html).not.toContain('data-testid="join-qr"');
  });
});
