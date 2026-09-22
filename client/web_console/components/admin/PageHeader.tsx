import s from "./page-header.module.css";

/**
 * Every admin page opens with this: the title (Barlow Condensed, the largest type
 * on the screen), one warm line under it, the page's actions on the right (the
 * shape shadcn-admin's page header has), and the image's organic blob bleeding
 * off the panel's top-left corner - B3's "a blob, once per screen, and big".
 *
 * The blob is absolutely positioned against the content panel (which clips it),
 * so it never takes layout space and never gets cut by the header's own box.
 */
export function PageHeader({
  title,
  description,
  actions,
  actionsFill = false,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  /** On a phone, stretch the actions across the row (a pill bar of two buttons). */
  actionsFill?: boolean;
}) {
  return (
    <header className={s.header}>
      <svg
        aria-hidden
        className={s.blob}
        focusable="false"
        viewBox="0 0 440 124"
      >
        <path
          className={s.blobA}
          d="M-40 -40 L400 -40 C418 14 366 56 296 72 C226 88 196 108 156 122 C116 134 24 130 -40 112 Z"
        />
        <path
          className={`${s.blobB} ec-drift`}
          d="M-40 -40 L236 -40 C250 0 212 34 160 46 C108 58 88 76 64 90 C40 102 0 100 -40 90 Z"
        />
      </svg>
      <div className={s.text}>
        {/* tabIndex=-1 + a stable id: a landing spot for focus when a button
            that had it (a "Try again", a filter-clear) unmounts on success -
            design review, 2026-09-22. Never in the Tab order itself. */}
        <h1 className={s.title} id="page-title" tabIndex={-1}>
          {title}
        </h1>
        {description && <p className={s.description}>{description}</p>}
      </div>
      {actions && (
        <div className={s.actions} data-fill={actionsFill || undefined}>
          {actions}
        </div>
      )}
    </header>
  );
}

/** The page's content area: the shell's padding, and a staggered entrance. */
export function PageBody({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`${s.body} ec-stagger ${className ?? ""}`}>{children}</div>
  );
}
