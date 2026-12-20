"use client";

/**
 * A form that saves and then loads the page again. Next.js 15 sometimes keeps showing the old list
 * after a save (the saved data is right, the update is dropped), and router.refresh() has the same fault.
 */
export function SaveForm({ action, ...props }: Omit<React.ComponentProps<"form">, "action"> & { action: (data: FormData) => Promise<void> }) {
  return (
    <form
      {...props}
      action={async (data) => {
        await action(data);
        window.location.reload();
      }}
    />
  );
}
