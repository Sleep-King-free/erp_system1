export interface DocumentRow {
  id:number
  document_no:string|null
  document_type:string
  partner_name:string|null
  document_date:string|null
  total_amount:string|null
  status:string
  created_at:string
  remark:string|null
}
interface Line {
  id:number
  line_no:number
  product_name:string|null
  spec:string|null
  unit:string|null
  quantity:string|null
  unit_price:string|null
  amount:string|null
  remark:string|null
}
export interface Review extends DocumentRow {
  revision:string
  items:Line[]
  line_notes:Record<number,string>
  item_total:string|null
  difference:string|null
}
export function documentDraft(row:DocumentRow){
  return {
    document_type:row.document_type,document_no:row.document_no??'',
    document_date:row.document_date??'',partner_name:row.partner_name??'',
    total_amount:row.total_amount??'',status:row.status,remark:row.remark??''
  }
}
export function documentPayload(form:ReturnType<typeof documentDraft>){
  const type=form.document_type.trim(), partner=form.partner_name.trim()
  const amount=form.total_amount.trim(), date=form.document_date
  if(!type || !partner) throw Error('请填写单据类型和往来单位。')
  if(type.length>20 || partner.length>100 || form.document_no.trim().length>50)
    throw Error('单据类型、往来单位或单号过长。')
  if(amount && !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount))
    throw Error('合计请填非负金额，整数最多 12 位，小数最多 2 位。')
  if(date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000') ||
    !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date))
    throw Error('请填写有效的单据日期。')
  if(!['PENDING','CONFIRMED'].includes(form.status)) throw Error('请选择确认状态。')
  return {
    document_type:type,document_no:form.document_no.trim()||null,document_date:date||null,
    partner_name:partner,total_amount:amount||null,status:form.status,remark:form.remark.trim()||null
  }
}
export function statusName(status:string){
  return status==='PENDING'?'待确认':status==='CONFIRMED'?'已确认':'未知状态'
}
export function money(value:string|null){
  if(value==null || value==='') return '待补'
  return '¥ '+value
}
