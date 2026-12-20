"use client";

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { NamePicker, type NameOption } from "@/client/components/admin/ui/name-picker";
import { grantAccess } from "./actions";

/** Grant access by hand: the investor and the startup are picked by name; the form sends their ids. */
export function GrantForm({ investors, startups }: { investors: NameOption[] | null; startups: NameOption[] | null }) {
  const [investor, setInvestor] = useState<string[]>([]);
  const [startup, setStartup] = useState<string[]>([]);
  return (
    <form
      data-grant-form
      action={async (data) => {
        await grantAccess(data);
        setInvestor([]);
        setStartup([]);
      }}
    >
      <div className="form">
        <div>
          <p className="mb-1 text-sm font-medium">Investor</p>
          <NamePicker single label="Investor" noun="investors" options={investors} picked={investor} onChange={setInvestor} />
          <input type="hidden" name="investorId" value={investor[0] ?? ""} />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Startup (optional)</p>
          <NamePicker single label="Startup (optional)" noun="startups" options={startups} picked={startup} onChange={setStartup} />
          <input type="hidden" name="startupId" value={startup[0] ?? ""} />
        </div>
      </div>
      <button type="submit" className="btn p mt-3" disabled={investor.length === 0}>
        <KeyRound className="ic" aria-hidden />
        Grant access
      </button>
    </form>
  );
}
