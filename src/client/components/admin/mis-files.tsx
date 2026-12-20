import { Download, FileSpreadsheet } from "lucide-react";
import { formatDateTime } from "@/shared/lib/utils";

export interface MisFileRow {
  id: number;
  file_name: string;
  size_bytes: number;
  created_at: string;
}

/** The founder's uploaded MIS spreadsheets, newest first, each downloadable. */
export function MisFiles({ files, ready }: { files: MisFileRow[]; ready: boolean }) {
  if (!ready) return <p className="sub">MIS uploads aren&apos;t switched on yet (MIGRATIONS/startup-mis.sql).</p>;
  if (files.length === 0) return <p className="sub">No MIS uploaded yet.</p>;
  return (
    <ul>
      {files.map((f) => (
        <li key={f.id}>
          <a href={`/api/mis/${f.id}`} className="li" title="Download">
            <span className="dot green">
              <FileSpreadsheet className="ic" aria-hidden />
            </span>
            <div>
              <b style={{ overflowWrap: "anywhere" }}>{f.file_name}</b>
              <small>{formatDateTime(f.created_at)}</small>
            </div>
            <Download className="ic" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}
