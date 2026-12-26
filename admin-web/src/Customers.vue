<script setup lang="ts">
import {computed,ref,watch,onMounted} from 'vue'
import {Search,Refresh,ArrowRight} from '@element-plus/icons-vue'
import {api,message,type Customer} from './api'
import Editor from './Editor.vue'
import {ElMessage} from 'element-plus'
import Detail from './Detail.vue'
import TagDictionary from './TagDictionary.vue'
const rows=ref<Customer[]>([]),busy=ref(false),error=ref(''),q=ref(''),owner=ref<number>(),vip=ref(false),page=ref(1),current=ref<Customer>()
const directory=ref(false), tagsOpen=ref(false)
const owners=computed(()=>{
  const groups=new Map<number,{id:number;count:number;vip:number}>()
  for(const customer of rows.value){
    const id=customer.owner_id
    const group=groups.get(id) ?? {id,count:0,vip:0}
    group.count++
    if(customer.importance_level==='VIP') group.vip++
    groups.set(id,group)
  }
  return [...groups.values()].sort((a,b)=>a.id-b.id)
})
const ownerQuery=ref(''), ownerPage=ref(1)
const emptyOwner=computed(()=>owner.value!=null && !owners.value.some(o=>o.id===owner.value))
const matchingOwners=computed(()=>{
  const keyword=ownerQuery.value.trim().replace(/^#\s*/, '')
  return owners.value.filter(group=>String(group.id).includes(keyword))
})
watch(ownerQuery,()=>ownerPage.value=1)
watch(()=>matchingOwners.value.length,count=>{
  ownerPage.value=Math.min(ownerPage.value, Math.max(1,Math.ceil(count/10)))
})
const vipCount=computed(()=>owners.value.reduce((sum,group)=>
  owner.value==null || owner.value===group.id ? sum+group.vip : sum,0))
function showDirectory(){
  reset()
  directory.value=true
}
function showCustomers(id?:number){
  reset()
  page.value=1
  owner.value=id
  directory.value=false
}
const results=computed(()=> rows.value.filter(c=>
  (owner.value==null || c.owner_id===owner.value) && (!vip.value || c.importance_level==='VIP') &&
  [c.name,c.contact,c.phone].some(s=>s?.toLowerCase().includes(q.value.trim().toLowerCase()))))
watch([owner,vip,q],()=>page.value=1)
watch(()=>results.value.length,count=>{
  page.value=Math.min(page.value,Math.max(1,Math.ceil(count/10)))
})
function reset(){q.value='';vip.value=false;owner.value=undefined}
async function load(){
  if(busy.value) return
  busy.value=true;error.value='';current.value=undefined
  try{
    const {data}=await api.get<Customer[]>('/customers')
    if(!Array.isArray(data)) throw Error('客户数据格式异常')
    rows.value=data
  }catch(e){error.value=message(e)}
  finally{busy.value=false}
}
const editor=ref<{customer?:Customer}>()
async function saved(text:string){
  if(!editor.value?.customer) showCustomers()
  editor.value=undefined
  ElMessage.success(text)
  await load()
}
onMounted(load)
</script>
<template>
<main class="wrap workspace">
<div class="bar actions">
  <h1>{{directory?'业务员列表':'客户档案'}}</h1>
  <el-button class="end" @click="tagsOpen=true">标签字典</el-button>
  <el-button :icon="Refresh" :loading="busy" @click="load">刷新</el-button>
  <el-button type="primary" :disabled="busy || !!error" @click="editor={}">新增客户</el-button>
</div>
<el-alert v-if="error" type="error" :title="error" :closable="false"/>
<el-skeleton v-else-if="busy" :rows="6" animated/>
<template v-else>
<div class="metrics">
  <button :class="{active:!directory && !vip && owner==null}" @click="showCustomers()">全部客户<strong>{{rows.length}}</strong></button>
  <button :class="{active:!directory && vip}" @click="directory=false;vip=!vip">{{owner==null?'VIP 客户':'名下 VIP 客户'}}<strong>{{vipCount}}</strong></button>
  <button :class="{active:directory}" @click="showDirectory">业务员列表 <ArrowRight class="icon"/><strong>{{owners.length}}</strong></button>
</div>
<section v-if="directory" class="panel">
  <div class="filters">
    <el-input v-model="ownerQuery" clearable :prefix-icon="Search" placeholder="搜索业务员编号" aria-label="搜索业务员编号" />
  </div>
  <div class="tablewrap">
    <table class="roster">
      <thead><tr><th>业务员</th><th>名下客户</th><th>VIP 客户</th><th>操作</th></tr></thead>
      <tbody><tr v-for="o in matchingOwners.slice((ownerPage-1)*10,ownerPage*10)" :key="o.id" @click="showCustomers(o.id)">
        <td>业务员 #{{o.id}}</td><td>{{o.count}}</td><td>{{o.vip}}</td>
        <td><button class="link" :aria-label="'查看业务员 #'+o.id+' 的客户'">查看客户 <ArrowRight class="icon"/></button></td>
      </tr></tbody>
    </table>
  </div>
  <el-empty v-if="!matchingOwners.length" :description="owners.length?'没有匹配的业务员':'暂无客户归属记录'"/>
  <footer class="bar">共 {{matchingOwners.length}} 位业务员
    <el-pagination class="end" v-model:current-page="ownerPage" :page-size="10" :total="matchingOwners.length" layout="prev, pager, next" hide-on-single-page />
  </footer>
</section>
<section v-else class="panel">
<div v-if="owner!=null" class="scope bar">
  <button class="link" @click="showDirectory">返回业务员列表</button>
  <strong>业务员 #{{owner}} 的客户</strong>
</div>
<div class="filters">
  <el-input v-model="q" clearable :prefix-icon="Search" placeholder="搜索客户名称、联系人或电话" aria-label="搜索客户" />
  <el-select v-model="owner" placeholder="全部业务员" clearable aria-label="业务员筛选">
    <el-option v-if="emptyOwner" :label="'业务员 #'+owner+'（0 位客户）'" :value="owner!" disabled/>
    <el-option v-for="o in owners" :key="o.id" :label="'业务员 #'+o.id+'（'+o.count+' 位客户）'" :value="o.id"/>
  </el-select>
  <el-button @click="reset">重置</el-button>
</div>
<div class="tablewrap">
<table><thead><tr><th>客户名称</th><th>等级</th><th>联系人</th><th>电话</th><th>业务员编号</th><th>操作</th></tr></thead>
<tbody><tr v-for="c in results.slice((page-1)*10,page*10)" :key="c.id">
  <td><button class="name" @click="current=c"><i>{{Array.from(c.name.replace(/^【模拟数据】\s*/,''))[0] || '客'}}</i>{{c.name}}</button></td>
  <td><span :class="['badge',{vip:c.importance_level==='VIP'}]">{{c.importance_level}}</span></td>
  <td>{{c.contact||'—'}}</td><td>{{c.phone||'—'}}</td><td>#{{c.owner_id}}</td>
  <td style="white-space:nowrap"><button class="link" style="margin-right:14px" @click="editor={customer:c}">编辑</button><button class="link" @click="current=c">详情 <ArrowRight class="icon"/></button></td>
</tr></tbody></table>
</div>
<el-empty v-if="!results.length" :description="emptyOwner?'该业务员名下已无客户':rows.length?'没有匹配的客户':'暂无客户'"/>
<footer class="bar">共 {{results.length}} 位客户<el-pagination class="end" v-model:current-page="page" :page-size="10" :total="results.length" layout="prev, pager, next" hide-on-single-page /></footer>
</section>
<p class="note">按客户归属编号汇总，仅显示已有客户的业务员。</p>
</template>
<TagDictionary v-if="tagsOpen" @close="tagsOpen=false"/>
<Editor v-if="editor" :customer="editor.customer" :owners="owners" @close="editor=undefined" @saved="saved"/>
<Detail v-if="current" :key="current.id" :customer="current" @close="current=undefined"/>
</main>
</template>
<style scoped>
.actions{flex-wrap:wrap}
.actions .el-button+.el-button{margin-left:0}
.scope{padding:18px 24px 0;font-size:14px}
.roster{min-width:460px}
.roster tbody tr{cursor:pointer}
@media(max-width:600px){.actions h1{width:100%}.actions .end{margin-left:0}}
</style>
