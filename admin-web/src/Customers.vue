<script setup lang="ts">
import {computed,ref,watch,onMounted} from 'vue'
import {useRouter} from 'vue-router'
import {Search,Refresh,ArrowRight} from '@element-plus/icons-vue'
import {api,message,useSession,type Customer} from './api'
import Editor from './Editor.vue'
import {ElMessage} from 'element-plus'
import Detail from './Detail.vue'
const session=useSession(), router=useRouter()
const rows=ref<Customer[]>([]),busy=ref(false),error=ref(''),q=ref(''),owner=ref<number>(),vip=ref(false),page=ref(1),current=ref<Customer>()
const owners=computed(()=>[...new Set(rows.value.map(c=>c.owner_id))].sort((a,b)=>a-b).map(id=>({id,count:rows.value.filter(c=>c.owner_id===id).length})))
const results=computed(()=> rows.value.filter(c=>
  (owner.value==null || c.owner_id===owner.value) && (!vip.value || c.importance_level==='VIP') &&
  [c.name,c.contact,c.phone].some(s=>s?.toLowerCase().includes(q.value.trim().toLowerCase()))))
watch([owner,vip,q],()=>page.value=1)
function reset(){q.value='';vip.value=false;owner.value=undefined}
async function load(){
  busy.value=true;error.value='';page.value=1;current.value=undefined
  try{
    const {data}=await api.get<Customer[]>('/customers')
    if(!Array.isArray(data)) throw Error('客户数据格式异常')
    rows.value=data
    if(!owners.value.some(o=>o.id===owner.value)) owner.value=undefined
  }catch(e){error.value=message(e)}
  finally{busy.value=false}
}
const editor=ref<{customer?:Customer}>()
async function saved(text:string){
  editor.value=undefined
  reset()
  ElMessage.success(text)
  await load()
}
onMounted(load)
function exit(){session.signOut();void router.replace('/login')}
</script>
<template>
<header><div class="wrap bar"><div class="brand"><b class="symbol">◒</b>智企盈辉</div><span>管理后台</span><div class="account">{{session.user?.username}}　<button @click="exit">退出登录</button></div></div></header>
<main class="wrap workspace">
<div class="bar"><h1>客户档案</h1><el-button class="end" :icon="Refresh" :loading="busy" @click="load">刷新</el-button><el-button type="primary" :disabled="busy || !!error" @click="editor={}">新增客户</el-button></div>
<el-alert v-if="error" type="error" :title="error" :closable="false"/>
<el-skeleton v-else-if="busy" :rows="6" animated/>
<template v-else>
<div class="metrics">
  <button :class="{active:!vip}" @click="reset">全部客户<strong>{{rows.length}}</strong></button>
  <button :class="{active:vip}" @click="vip=!vip">VIP 客户<strong>{{rows.filter(c=>c.importance_level==='VIP').length}}</strong></button>
  <div>有客户的业务员<strong>{{owners.length}}</strong></div>
</div>
<section class="panel">
<div class="filters">
  <el-input v-model="q" clearable :prefix-icon="Search" placeholder="搜索客户名称、联系人或电话" aria-label="搜索客户" />
  <el-select v-model="owner" placeholder="全部业务员" clearable aria-label="业务员筛选">
    <el-option v-for="o in owners" :key="o.id" :label="'业务员 #'+o.id+'（'+o.count+' 位客户）'" :value="o.id"/>
  </el-select>
  <el-button @click="reset">重置</el-button>
</div>
<div class="tablewrap">
<table><thead><tr><th>客户名称</th><th>等级</th><th>联系人</th><th>电话</th><th>业务员编号</th><th>操作</th></tr></thead>
<tbody><tr v-for="c in results.slice((page-1)*10,page*10)" :key="c.id">
  <td><button class="name" @click="current=c"><i>{{c.name.slice(0,1)}}</i>{{c.name}}</button></td>
  <td><span :class="['badge',{vip:c.importance_level==='VIP'}]">{{c.importance_level}}</span></td>
  <td>{{c.contact||'—'}}</td><td>{{c.phone||'—'}}</td><td>#{{c.owner_id}}</td>
  <td style="white-space:nowrap"><button class="link" style="margin-right:14px" @click="editor={customer:c}">编辑</button><button class="link" @click="current=c">详情 <ArrowRight class="icon"/></button></td>
</tr></tbody></table>
</div>
<el-empty v-if="!results.length" :description="rows.length?'没有匹配的客户':'暂无客户'"/>
<footer class="bar">共 {{results.length}} 位客户<el-pagination class="end" v-model:current-page="page" :page-size="10" :total="results.length" layout="prev, pager, next" hide-on-single-page /></footer>
</section>
<p class="note">按客户归属编号汇总，仅显示已有客户的业务员。</p>
</template>
<Editor v-if="editor" :customer="editor.customer" :owners="owners" @close="editor=undefined" @saved="saved"/>
<Detail v-if="current" :key="current.id" :customer="current" @close="current=undefined"/>
</main>
</template>
