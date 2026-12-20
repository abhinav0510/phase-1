import { Sparkles } from "lucide-react";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { toRupees } from "@/shared/lib/currency";
import { PROFILE_FIELDS, SECTIONS, displayValue, isFilled, recordValue, type Answers } from "@/shared/lib/profile-fields";
import type { Startup } from "@/shared/types/db";

/**
 * Every Complete Profile question, one tab per section: the founder's answer beside
 * what is on the startup record, with new or changed answers flagged. Used on the
 * profile review page and the startup page, so the team sees the same thing on both.
 */
export function ProfileAnswers({ startup, answers }: { startup: Startup | null; answers: Answers | null }) {
  return (
    <>
      <Tabs
        name="section"
        look="inner"
        label="Profile sections"
        items={SECTIONS.map((s) => {
          const fields = PROFILE_FIELDS.filter((f) => f.section === s.key);
          return {
            key: s.key,
            label: s.title,
            count: fields.length,
            content: (
              <section className="card" data-profile-section={s.key}>
                <header>
                  <h2>{s.title}</h2>
                </header>
                <div className="scroll">
                  <table className="ans min-w-[520px]">
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Founder&apos;s answer</th>
                        <th>On record</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fields.map((f) => {
                        const answer = toRupees(displayValue(answers?.[f.key]));
                        const rec = recordValue(f, startup) ?? "";
                        const changed = isFilled(answer) && isFilled(rec) && answer !== rec;
                        const added = isFilled(answer) && !isFilled(rec);
                        const cut = f.label.lastIndexOf(" ") + 1; // the mark stays on the line of the last word
                        return (
                          <tr key={f.key} data-field={f.key}>
                            <td>
                              {f.matching ? (
                                <>
                                  {f.label.slice(0, cut)}
                                  <span className="whitespace-nowrap">
                                    {f.label.slice(cut)}
                                    <span className="spk" title="Used for matching">
                                      <Sparkles className="ic" aria-label="Used for matching" />
                                    </span>
                                  </span>
                                </>
                              ) : (
                                f.label
                              )}
                            </td>
                            <td className="whitespace-pre-wrap" style={changed || added ? { fontWeight: 550 } : undefined}>
                              {f.type === "url" && /^https?:\/\/\S+$/i.test(answer) ? (
                                <a href={answer} target="_blank" rel="noopener noreferrer">
                                  {answer}
                                </a>
                              ) : (
                                answer || "—"
                              )}
                              {changed ? <Badge tone="amber" className="ml-2">changed</Badge> : null}
                              {added ? <Badge tone="blue" className="ml-2">new</Badge> : null}
                            </td>
                            <td className="whitespace-pre-wrap">{rec || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ),
          };
        })}
      />
      <p className="sub" style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6 }}>
        <Sparkles className="ic" style={{ width: 15, height: 15, color: "var(--sky)" }} aria-hidden />
        Used for matching
      </p>
    </>
  );
}
