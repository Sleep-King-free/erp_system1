<script setup lang="ts">
import {onMounted,ref} from 'vue'
import {api,message,type Customer,type Chat,type Order} from './api'
const props=defineProps<{customer:Customer}>()
defineEmits(['close'])
const id=props.customer.id
const chats=ref<Chat[]>([]),orders=ref<Order[]>([]),total=ref(0),page=ref(0)
const chatError=ref(''),orderError=ref(''),loadingChat=ref(true),loadingOrders=ref(true)
async function readChat(){
  loadingChat.value=true;chatError.value=''
  try{
    const {data}=await api.get<Chat[]>('/chat-records',{params:{customer_id:id}})
    if(!Array.isArray(data)||data.some(row=>row.customer_id!==id)) throw Error('聊天记录与客户不匹配')
    chats.value=data.slice().reverse()
  }catch(e){chatError.value=message(e)}
  finally{loadingChat.value=false}
}
async function readOrders(){
  loadingOrders.value=true;orderError.value=''
  try{
    const {data}=await api.get<{items:Order[],total:number}>('/customers/'+id+'/orders',{params:{page:page.value+1,page_size:20}})
    if(!Array.isArray(data.items)||data.items.some(r=>r.customer_id!==id)) throw Error('订单与客户不匹配')
    orders.value.push(...data.items);total.value=data.items.length?data.total:orders.value.length;page.value++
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
<p v-if="orderError" class="err">{{orderError}} <button @click="readOrders">重试</button></p>
<p v-else-if="loadingOrders">读取中…</p><p v-else-if="!total" class="note">暂无订单记录</p>
<el-button v-else-if="orders.length<total" @click="readOrders">加载更多</el-button>
<h3>聊天记录</h3>
<p v-if="chatError" class="err">{{chatError}} <button @click="readChat">重试</button></p>
<p v-else-if="loadingChat">读取中…</p><p v-else-if="!chats.length" class="note">暂无聊天记录</p>
<article v-for="r in chats" :key="r.id" class="record"><small>{{r.occurred_at?.replace('T',' ').slice(0,16)}}</small><div class="bubble">{{r.content}}</div></article>
</el-drawer>
</template>
