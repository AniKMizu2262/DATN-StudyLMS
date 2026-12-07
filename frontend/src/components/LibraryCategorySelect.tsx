import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";
export type LibraryCategory = { category_id: number; name: string };
export default function LibraryCategorySelect({token, value, onChange, disabled}: {token:string;value?:string;onChange?:(v:string)=>void;disabled?:boolean}) {
  const [categories,setCategories]=useState<LibraryCategory[]>([]);
  const [error,setError]=useState("");
  useEffect(()=>{ const c=new AbortController();setError("");apiRequest<{success:boolean;data:LibraryCategory[]}>("/documents/library/categories",{token,signal:c.signal}).then(r=>{if(!c.signal.aborted)setCategories(r.data);}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:"Không tải được danh mục");});return ()=>c.abort();},[token]);
  return <><select aria-label="Lĩnh vực" name="category_id" value={value} onChange={onChange ? e=>onChange(e.target.value):undefined} disabled={disabled || !!error}><option value="">Chưa phân loại</option>{categories.map(c=><option key={c.category_id} value={c.category_id}>{c.name}</option>)}</select>{error&&<small role="alert">{error}</small>}</>;
}
