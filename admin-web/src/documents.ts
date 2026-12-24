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
  items:Line[]
  line_notes:Record<number,string>
  item_total:string|null
  difference:string|null
}
export function statusName(status:string){
  return status==='PENDING'?'待确认':status==='CONFIRMED'?'已确认':'未知状态'
}
export function money(value:string|null){
  if(value==null || value==='') return '待补'
  return '¥ '+value
}
