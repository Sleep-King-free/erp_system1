export interface Tag { id:number; name:string; category?:string|null }
export interface Rule { id:number; keyword:string; tag_id:number }
export interface Dictionary { tags:Tag[]; rules:Rule[] }
export type Kind='tag'|'rule'
export type Draft={kind:Kind; id?:number; text:string; category:string; target?:number; remove:boolean}
const validId=(n:unknown)=>typeof n==='number' && Number.isSafeInteger(n) && n>0
const nonblank=(s:unknown)=>typeof s==='string' && !!s.trim()

export function dictionary(tags:Tag[],rules:Rule[]):Dictionary {
  if(!Array.isArray(tags) || tags.some(t=>!t || !validId(t.id) || !nonblank(t.name) ||
    (t.category!=null && typeof t.category!=='string')) ||
    new Set(tags.map(t=>t.id)).size!==tags.length) throw Error('标签列表异常，请刷新。')
  if(!Array.isArray(rules) || rules.some(r=>!r || !validId(r.id) || !validId(r.tag_id) ||
    typeof r.keyword!=='string') || new Set(rules.map(r=>r.id)).size!==rules.length)
    throw Error('关键词规则列表异常，请刷新。')
  return {tags,rules}
}

export function preview({tags,rules}:Dictionary,sample:string){
  const matches=new Map<number,Rule[]>()
  for(const rule of rules){
    if(!rule.keyword || !sample.includes(rule.keyword)) continue
    const group=matches.get(rule.tag_id)
    if(group) group.push(rule)
    else matches.set(rule.tag_id,[rule])
  }
  const hits=tags.flatMap(tag=>{
    const reasons=matches.get(tag.id)
    if(!reasons) return []
    matches.delete(tag.id)
    return [{...tag,reasons}]
  })
  return {hits,missing:Array.from(matches.values()).flat()}
}

// 比对用户开始编辑时的记录，避免在提交前已知的冲突。
export function change(before:Dictionary,latest:Dictionary,d:Draft){
  const tag=d.kind==='tag'
  const path=tag?'/tags':'/tag-rules'
  if(d.id!=null){
    if(!validId(d.id)) throw Error('编号无效。')
    const original=(tag?before.tags:before.rules).find(r=>r.id===d.id)
    const current=(tag?latest.tags:latest.rules).find(r=>r.id===d.id)
    if(!original || !current || JSON.stringify(current)!==JSON.stringify(original))
      throw Error('记录已变化，请取消编辑并刷新。')
  }
  if(!tag){
    const targets=new Set([d.target,before.rules.find(r=>r.id===d.id)?.tag_id])
    for(const target of targets){
      if(target==null) continue
      const previous=before.tags.find(t=>t.id===target)
      const current=latest.tags.find(t=>t.id===target)
      if(previous?.name!==current?.name || previous?.category!==current?.category)
        throw Error('关联标签已变化，请取消编辑并刷新。')
    }
  }
  if(d.remove){
    if(!d.id) throw Error('缺少要删除的记录。')
    if(tag && latest.rules.some(r=>r.tag_id===d.id)) throw Error('请先调整关联的关键词规则。')
    return {method:'DELETE',url:path+'/'+d.id}
  }
  const text=d.text.trim(), category=d.category.trim()
  if(!text) throw Error(tag?'请输入标签名称。':'请输入关键词。')
  if(tag){
    if(text.length>50 || category.length>50) throw Error('标签名称和分类最多各 50 字。')
    if(latest.tags.some(t=>t.id!==d.id && t.name.trim().toLowerCase()===text.toLowerCase()))
      throw Error('已有同名标签。')
  }else{
    if(text.length>100) throw Error('关键词最多 100 字。')
    if(!latest.tags.some(t=>t.id===d.target)) throw Error('请选择有效的关联标签。')
    if(latest.rules.some(r=>r.id!==d.id && r.keyword.trim()===text && r.tag_id===d.target))
      throw Error('此关键词已关联所选标签。')
  }
  const data=tag?{name:text,category:category||null}:{keyword:text,tag_id:d.target}
  return {method:d.id?'PUT':'POST',url:d.id?path+'/'+d.id:path,data}
}
