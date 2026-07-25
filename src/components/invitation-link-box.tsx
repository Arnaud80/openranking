"use client";

export function InvitationLinkBox({ link }: { link: string }) {
  return (
    <div className="field-row">
      <input type="text" readOnly value={link} />
      <button
        type="button"
        className="pill pill--outline pill--sm"
        onClick={() => navigator.clipboard.writeText(link)}
      >
        Copier
      </button>
    </div>
  );
}
