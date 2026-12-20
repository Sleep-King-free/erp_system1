import axios from 'axios'
import {defineStore} from 'pinia'
import {ref} from 'vue'

interface User {username:string;role:string;id:number}
export interface Customer {id:number;name:string;owner_id:number;importance_level:string;contact?:string;phone?:string;industry?:string;source?:string}
export interface Chat {id:number;customer_id:number;content:string;occurred_at?:string|null;channel?:string|null}
export interface Order {id:number;customer_id:number;amount:string;order_date:string;sales_name?:string;sales_id:number}
export const api=axios.create({baseURL:'/api/v1',timeout:12000})
export const expired=ref<()=>void>()
let token=''
api.interceptors.request.use(config=>{
  if(token) config.headers.Authorization='Bearer '+token
  return config
})
api.interceptors.response.use(r=>r,err=>{
  if(token && err.response?.status===401 && err.config?.headers?.Authorization==='Bearer '+token) expired.value?.()
  return Promise.reject(err)
})
export function message(e:unknown){
  if(axios.isAxiosError(e)){
    if(e.response?.status===401) return '账号或密码不正确，请重试。'
    if(e.response?.status===403) return '当前账号无权访问。'
    if(!e.response || e.response.status>=500) return '服务暂时不可用，请检查本机 8000 端口的后端是否已启动。'
    return '请求未完成，请重新尝试。'
  }
  return e instanceof Error?e.message:'读取失败，请重试。'
}
export const useSession=defineStore('session',()=>{
  const user=ref<User|null>(null),notice=ref('')
  function signOut(reason=''){token='';user.value=null;notice.value=reason}
  async function login(username:string,password:string){
    signOut()
    const {data}=await api.post('/auth/login',new URLSearchParams({username,password}))
    if(!data?.access_token) throw Error('没有收到有效登录凭证。')
    const me=await api.get<User>('/auth/me',{headers:{Authorization:'Bearer '+data.access_token}})
    if(me.data.role!=='ADMIN') throw Error('请使用管理员账号登录。业务员请使用微信小程序。')
    token=data.access_token
    user.value=me.data
  }
  return {user,notice,signOut,login}
})
