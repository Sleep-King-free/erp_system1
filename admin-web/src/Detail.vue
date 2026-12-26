<script setup lang="ts">
import {computed,onMounted,ref,watch} from 'vue'
import {api,message,type Customer,type Chat,type Order} from './api'
const props=defineProps<{customer:Customer}>()
defineEmits(['close'])
const id=props.customer.id
const chats=ref<Chat[]>([]),orders=ref<Order[]>([]),total=ref(0),page=ref(0)
const chatError=ref(''),orderError=ref(''),loadingChat=ref(true),loadingOrders=ref(false)
const keyword=ref(''),chatPage=ref(1)
const chatPageSize=10
const matches=computed(()=>{
  const query=keyword.value.trim().toLowerCase()
  return query ? chats.value.filter(row=>row.content.toLowerCase().includes(query)) : chats.value
})
const visibleChats=computed(()=>matches.value.slice((chatPage.value-1)*chatPageSize,chatPage.value*chatPageSize))
watch(keyword,()=>{chatPage.value=1})
async function readChat(){
  loadingChat.value=true;chatError.value=''
  try{
    const {data}=await api.get<Chat[]>('/chat-records',{params:{customer_id:id}})
    if(!Array.isArray(data)||data.some(row=>!row || row.customer_id!==id || typeof row.content!=='string')) throw Error('聊天记录与客户不匹配')
    chats.value=data.slice().reverse()
  }catch(e){chatError.value=message(e)}
  finally{loadingChat.value=false}
}
async function readOrders(){
  if(loadingOrders.value || (page.value>0 && orders.value.length>=total.value)) return
  loadingOrders.value=true;orderError.value=''
  try{
    const params={page:page.value+1,page_size:20}
    const {data}=await api.get<{items:Order[],total:number,page:number,page_size:number}>('/customers/'+id+'/orders',{params})
    if(!Array.isArray(data?.items)||data.items.some(r=>!r || r.customer_id!==id || !Number.isInteger(r.id))) throw Error('订单与客户不匹配')
    const ids=new Set([...orders.value,...data.items].map(r=>r.id))
    const expected=Math.min(params.page_size,data.total-orders.value.length)
    if(data.page!==params.page || data.page_size!==params.page_size ||
      !Number.isSafeInteger(data.total) || (page.value>0 && data.total!==total.value) ||
      data.items.length!==expected || ids.size!==orders.value.length+data.items.length){
      // 偏移分页出现重复或缺口后，继续请求同一页无法恢复完整列表。
      orders.value=[];total.value=0;page.value=0
      throw Error('订单列表已变化或返回不完整，请从第一页重新加载。')
    }
    orders.value.push(...data.items);total.value=data.total;page.value++
  }catch(e){orderError.value=message(e)}
  finally{loadingOrders.value=false}
}
onMounted(()=>{void readOrders();void readChat()})
</script>
<template>
<el-drawer :model-value="true" title="客户详情" size="min(540px, 100%)" @closed="$emit('close')">
<h2>{{customer.name}}</h2><span class="badge" :class="{vip:customer.importance_level==='VIP'}">{{customer.importance_level}}</span>
<dl><dt>联系人</dt><dd>{{customer.contact||'未填写'}}</dd><dt>电话</dt><dd>{{customer.phone||'未填写'}}</dd>
<dt>行业</dt><dd>{{customer.industry||'未填写'}}</dd><dt>来源</dt><dd>{{customer.source||'未填写'}}</dd><dt>业务员编号</dt><dd>#{{customer.owner_id}}</dd></dl>
<h3>订单记录</h3>
<div v-for="o in orders" :key="o.id" class="record"><strong style="float:right">¥ {{Number(o.amount).toFixed(2)}}</strong>{{o.order_date}} · {{o.sales_name||'#'+o.sales_id}}</div>
<p v-if="orderError" role="alert" class="err">{{orderError}} <button class="link" @click="readOrders">{{page?'重试当前页':'重新加载订单'}}</button></p>
<p v-else-if="loadingOrders">读取中…</p><p v-else-if="!total" class="note">暂无订单记录</p>
<el-button v-else-if="orders.length<total" @click="readOrders">加载更多</el-button>
<h3>聊天记录</h3>
<p v-if="chatError" class="err">{{chatError}} <button @click="readChat">重试</button></p>
<p v-else-if="loadingChat">读取中…</p><p v-else-if="!chats.length" class="note">暂无聊天记录</p>
<template v-else>
  <el-input v-model="keyword" clearable placeholder="搜索该客户的聊天内容" aria-label="搜索聊天记录"/>
  <p class="summary" aria-live="polite">
    {{keyword.trim() ? '匹配 '+matches.length+' 条，共 '+chats.length+' 条' : '共 '+chats.length+' 条，最新记录在前'}}
  </p>
  <p v-if="!matches.length" class="note">没有匹配的聊天记录</p>
  <article v-for="r in visibleChats" :key="r.id" class="record">
    <small>{{r.occurred_at?.replace('T',' ').slice(0,16) || '时间未记录'}}</small>
    <small v-if="r.channel"> · {{r.channel==='TXT导入'?'TXT 导入':r.channel}}</small>
    <div class="bubble">{{r.content}}</div>
  </article>
  <el-pagination v-model:current-page="chatPage" :page-size="chatPageSize" :total="matches.length"
    :pager-count="5" layout="prev, pager, next" hide-on-single-page small />
</template>
</el-drawer>
</template>
<style scoped>
.summary{margin:8px 0 12px;color:#536c65;font-size:13px}
</style>
