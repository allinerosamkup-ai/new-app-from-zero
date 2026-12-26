import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
type P={children:ReactNode;className?:string};
export function StitchButton({variant="primary",className="",...props}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:"primary"|"secondary"}){return <button {...props} className={`btn ${variant==="primary"?"btn-primary":"btn-secondary"} ${className}`}/>;}
export function StitchCard({children,className="",...props}:P&HTMLAttributes<HTMLDivElement>){return <div {...props} className={`airia-card ${className}`}>{children}</div>;}
export function StitchChip({children}:P){return <span className="airia-chip">{children}</span>;}
export function StitchSeal({children}:P){return <span className="airia-seal">{children}</span>;}
