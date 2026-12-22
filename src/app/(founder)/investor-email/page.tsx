import { Presentation } from "lucide-react";
import { requireFounder } from "@/server/auth/session";
import { getOwnInvestorEmail } from "@/server/data/founder/investor-email";
import { getOwnStartup } from "@/server/data/founder";
import { PageHeader, Card, CardHeader, CardBody, EmptyState } from "@/client/components/founder/ui";
import { Reveal } from "@/client/components/founder/motion";
import { EmailCard, FirstEmail } from "./email-view";

export const dynamic = "force-dynamic";

/**
 * The email Sidana sends investors about the founder's startup, built from the same template and
 * write-up the sender uses. Parts that change for each investor are shown as placeholders.
 */
export default async function InvestorEmailPage() {
  const { startupId } = await requireFounder();
  const [mail, startup] = await Promise.all([getOwnInvestorEmail(startupId), getOwnStartup(startupId)]);
  const contact = startup?.owner_name ?? "your Sidana contact";
  const header = (
    <PageHeader
      eyebrow="Investor materials"
      title="Investor Email"
      subtitle="What Sidana sends investors about your startup. Highlighted parts change for each investor."
    />
  );

  if (mail.state !== "ready" || mail.first.length === 0) {
    return (
      <div className="space-y-5">
        {header}
        <Reveal>
          <Card>
            <CardBody className="p-8">
              <EmptyState
                title="Your investor email isn't ready to show yet"
                message={`Once your write-up is in place for outreach, it appears here. Questions? Ask ${contact}.`}
              />
            </CardBody>
          </Card>
        </Reveal>
      </div>
    );
  }

  const { named, anonymous } = mail.followUps;
  return (
    <div className="space-y-5">
      {header}
      <Reveal>
        <Card>
          <CardHeader title="First email" subtitle="The email that introduces your startup to an investor" />
          <CardBody className="pt-3">
            <FirstEmail versions={mail.first} />
          </CardBody>
        </Card>
      </Reveal>

      {named.length || anonymous.length ? (
        <Reveal delay={0.06}>
          <Card>
            <CardHeader
              title="Follow-ups"
              subtitle="Sent in the same email thread when an investor hasn't replied yet"
            />
            <CardBody className="space-y-5 pt-3">
              {[
                { key: "named", title: "To investors who know Sidana", list: named },
                { key: "anonymous", title: "After the anonymous first email", list: anonymous },
              ]
                .filter((g) => g.list.length)
                .map((g) => (
                  <section key={g.key} data-followups={g.key} className="space-y-3">
                    {named.length && anonymous.length ? <h4 className="text-xs font-semibold text-navy-500">{g.title}</h4> : null}
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                      {g.list.map((v) => (
                        <div key={v.key} className="space-y-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-ocean-600">{v.label}</p>
                          <EmailCard v={v} compact />
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
            </CardBody>
          </Card>
        </Reveal>
      ) : null}

      {mail.deckLink ? (
        <Reveal delay={0.1}>
          <Card>
            <CardHeader title="Deck shared with the full email" subtitle="Investors open it from the link in the email" />
            <CardBody className="pt-3">
              <div className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ocean-50 text-ocean-600">
                  <Presentation className="h-4 w-4" />
                </span>
                <a
                  href={mail.deckLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-deck
                  className="min-w-0 break-all text-sm font-medium text-tide underline decoration-navy-200 underline-offset-4 hover:decoration-ocean-600"
                >
                  {mail.deckLink}
                </a>
              </div>
              <p className="mt-3 text-xs text-navy-400">
                Something out of date? Tell {contact} and it is changed for the next emails.
              </p>
            </CardBody>
          </Card>
        </Reveal>
      ) : null}
    </div>
  );
}
