"use client";

import { Drawer } from "@/client/components/admin/ui/drawer";

/**
 * The CRM's side panel (the walkthrough design). The page renders it when the URL has ?open=…, so a
 * panel can be linked to, and Back closes it. Opening and closing are full page loads.
 */
export function CrmDrawer(props: {
  closeHref: string;
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badges?: React.ReactNode;
  bare?: boolean;
  children: React.ReactNode;
}) {
  return <Drawer data-crm-drawer {...props} />;
}
