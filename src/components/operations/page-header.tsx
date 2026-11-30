import type { ReactNode } from "react";

/** One frame for every Operations area; content panels start below the title. */
export function OperationsPageHeader({
  title,
  description,
  meta,
  showMetaOnMobile = false,
}: {
  title: string;
  description: string;
  meta?: ReactNode;
  showMetaOnMobile?: boolean;
}) {
  return (
    <header
      className={`ops-page-header${showMetaOnMobile ? " ops-page-header-actions" : ""}`}
    >
      <div className="ops-page-heading">
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {meta && <div className="ops-page-meta">{meta}</div>}
    </header>
  );
}
