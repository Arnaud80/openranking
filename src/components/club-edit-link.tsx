import Link from "next/link";
export function ClubEditLink({id,nom}:{id:string;nom:string}) {
  return <Link href={`/clubs/${id}/modifier`} className="club-edit" aria-label={`Modifier ${nom}`} title="Modifier la fiche"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 3 5 5M4 20l4-1L21 6a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/></svg></Link>;
}
