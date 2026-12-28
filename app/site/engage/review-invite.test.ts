import { describe, expect, it } from "vitest";
import { renderEmail } from "../email/templates";
import { withInviteCopy } from "../pages.server";
import { inviteAddress, inviteMode, invitesFor } from "./review-ask.server";
import { deliveryEmailAsks, inviteCap, sendDueInvites, triggerEmail } from "./review-invite.server";

const TO = "cardbit.com+abc123@invite.trustpilot.com";
const on = { SITE_REVIEW_INVITES: "on", TRUSTPILOT_AFS_EMAIL: TO }, staff = { ...on, SITE_REVIEW_INVITES: "staff" };

describe("Trustpilot invitations", () => {
  it("stay off without the switch or our Trustpilot address, and then never touch the database", async () => {
    expect([inviteMode({}), inviteMode(on), inviteMode(staff), inviteMode({ SITE_REVIEW_INVITES: "true" })]).toEqual(["off", "on", "staff", "off"]);
    expect([inviteAddress(on), inviteAddress({}), inviteAddress({ TRUSTPILOT_AFS_EMAIL: "someone@gmail.com" })]).toEqual([TO, null, null]);
    const noDb = null as never;
    for (const env of [{}, { SITE_REVIEW_INVITES: "on" }, { TRUSTPILOT_AFS_EMAIL: TO }]) {
      expect(await deliveryEmailAsks(noDb, { id: "s", customerId: "c", toEmail: "a@b.co" }, env)).toBe(true);
      expect(await sendDueInvites({ db: noDb, mailer: noDb, env })).toEqual({ sent: 0, skipped: 0, failed: 0 });
    }
  });

  it("go to staff while testing, then to everyone but staff", () => {
    expect([invitesFor("trevor@cardbit.com", staff), invitesFor("a@gmail.com", staff)]).toEqual([true, false]);
    expect([invitesFor("trevor@cardbit.com", on), invitesFor("a@gmail.com", on)]).toEqual([false, true]);
    expect([inviteCap({}), inviteCap({ SITE_REVIEW_INVITE_CAP: "0" }), inviteCap({ SITE_REVIEW_INVITE_CAP: "x" })]).toEqual([290, 0, 290]);
  });

  it("the trigger email carries the snippet Trustpilot reads, in both parts", () => {
    const m = triggerEmail(TO, { name: "Ann-Marie </script> Lee", email: "ann@example.com" }, "shp1");
    expect(m.to).toBe(TO);
    for (const part of [m.html, m.text]) {
      const json = part.match(/<script type="application\/json\+trustpilot">([\s\S]*?)<\/script>/)![1];
      expect(JSON.parse(json)).toEqual({ recipientName: "Ann-Marie", recipientEmail: "ann@example.com", referenceId: "shp1", locale: "en-US" });
    }
    const name = (n: string | null) => JSON.parse(triggerEmail(TO, { name: n, email: "a@b.co" }, "s").text.match(/\{[\s\S]*\}/)![0]).recipientName;
    expect([name(null), name("  "), name("<b>")]).toEqual(["Collector", "Collector", "b"]);
  });

  it("the delivery email leaves out the review box only when it is told to", () => {
    const mail = (review?: boolean) => renderEmail("shipment_delivered", { shipmentId: "s1", cardCount: 2, trackingUrl: null, review }, { CARDBIT_SITE_URL: "https://site.test" });
    expect(mail().html).toBe(mail(true).html);
    const quiet = mail(false);
    expect(quiet.html + quiet.text).not.toMatch(/trustpilot|Share Your Experience|Tell other collectors/i);
    expect(quiet.html).toContain("Made It Home!");
    expect(quiet.text).toContain("Ready for your next rip?");
  });

  it("the Privacy Policy names the invitation only while customers get one", () => {
    const html = "a<!--review-invites--><li>x</li><!--/review-invites-->b";
    expect([withInviteCopy(html, {}), withInviteCopy(html, staff), withInviteCopy(html, on)]).toEqual(["ab", "ab", html]);
  });
});
