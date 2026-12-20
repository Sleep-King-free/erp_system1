import type { Customer } from './api'
import type { AxiosInstance } from 'axios'

export function draft(c?:Customer) {
  return {
    name:c?.name ?? '', contact:c?.contact ?? '', phone:c?.phone ?? '',
    industry:c?.industry ?? '', source:c?.source ?? '',
    importance_level:c?.importance_level ?? '普通', owner_id:c?.owner_id
  }
}

export function changes(form:ReturnType<typeof draft>, original?:Customer) {
  if (!form.name.trim()) throw Error('请填写客户名称。')
  if (!form.owner_id) throw Error('请选择归属业务员。')
  const base = draft(original)
  const body:Record<string, string|number|null> = {}
  for (const key of Object.keys(form) as (keyof typeof form)[]) {
    const raw = form[key]
    if (original && raw === base[key]) continue
    const value = typeof raw === 'string' ? raw.trim() : raw
    body[key] = value || null
  }
  if (!Object.keys(body).length) throw Error('还没有修改内容。')
  return body
}

export async function removeCustomer(api:AxiosInstance, customer:Customer, typed:string) {
  if (!customer.name || typed !== customer.name) throw Error('请输入完整客户名称。')
  const url = '/customers/' + customer.id
  const [orders,chats] = await Promise.all([
    api.get(url + '/orders',{params:{page:1,page_size:1}}),
    api.get('/chat-records',{params:{customer_id:customer.id}})
  ])
  if (orders.data?.total !== 0 || !Array.isArray(orders.data?.items) || orders.data.items.length ||
      !Array.isArray(chats.data) || chats.data.length) {
    throw Error('存在关联订单或聊天记录，或无法确认记录为空，已停止删除。')
  }
  const fresh = (await api.get<Customer>(url)).data
  if (fresh.id !== customer.id || JSON.stringify(draft(fresh)) !== JSON.stringify(draft(customer))) {
    throw Error('客户资料已变化，请刷新后核对。')
  }
  await api.delete(url)
}
