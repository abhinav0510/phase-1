import { FileText } from "lucide-react";
import { Empty, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { requireAdmin } from "@/server/auth/session";
import { getChatTranscript, listChatThreads } from "@/server/data/admin";
import { cn, formatDateTime } from "@/shared/lib/utils";
import { ChatList } from "./chat-list";

export const dynamic = "force-dynamic";

/** Every investor–founder chat, read-only (clause 2.11). ?thread=<id> opens one transcript; without it, the latest. */
export default async function AdminChats({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const { rows, ready } = await listChatThreads();
  const wanted = Number(sp.thread ?? "");
  const current = rows.find((t) => t.id === wanted) ?? rows[0];
  const open = current ? await getChatTranscript(current.id) : null;

  return (
    <>
      <PageHead title="Investor chats" sub={`${rows.length} chats`} />
      {!ready ? (
        <Panel>
          <Empty title="Chat tables not created yet" message="Run MIGRATIONS/015-chat.sql in Supabase." />
        </Panel>
      ) : rows.length === 0 ? (
        <Panel>
          <Empty title="No investor–founder chats yet" />
        </Panel>
      ) : (
        <div className="split">
          <ChatList
            openId={open?.thread.id ?? null}
            items={rows.map((t) => ({
              id: t.id,
              startup: t.startup_name,
              investor: t.investor_name,
              messages: t.message_count,
              last: t.last_body ?? "—",
              when: formatDateTime(t.last_message_at),
            }))}
          />
          {open ? (
            <Panel title={`${open.thread.startup_name} ↔ ${open.thread.investor_name}`} sub="Transcript · read-only">
              {open.messages.length ? (
                <ol>
                  {open.messages.map((m) => (
                    <li key={m.id} className={cn("msg [overflow-wrap:anywhere]", m.sender_role)}>
                      <small>
                        <b>
                          {m.sender_role === "system"
                            ? "Sidana Ventures (automatic)"
                            : m.sender_role === "founder"
                              ? open.thread.startup_name
                              : open.thread.investor_name}
                        </b>{" "}
                        ({m.sender_role}) · {formatDateTime(m.created_at)}
                      </small>
                      {m.body ? <p className="whitespace-pre-line">{m.body}</p> : null}
                      {m.attachment_path ? (
                        <a href={`/api/chat/attachment/${m.id}?download=1`} className="btn s mt-1.5 max-w-full !whitespace-normal">
                          <FileText className="ic" aria-hidden />
                          Attachment: {m.attachment_name ?? "file"}
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty title="No messages in this thread yet" />
              )}
            </Panel>
          ) : null}
        </div>
      )}
    </>
  );
}
