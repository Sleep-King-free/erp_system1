<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import {Refresh,Search,ArrowRight} from '@element-plus/icons-vue'
import {api,message} from './api'
import DocumentReview from './DocumentReview.vue'
import {money,statusName,type DocumentRow} from './documents'

const types=['采购单','销售单','采购清单','询价函','发票','送货单','快递面单','其他']
const keyword=ref(''),kind=ref(''),status=ref('')
const rows=ref<DocumentRow[]>([]),selected=ref<{id:number;edit:boolean}>()
const busy=ref(false),error=ref(''),page=ref(1),total=ref(0)
const pageSize=10
let request:AbortController|undefined
let timer:ReturnType<typeof setTimeout>|undefined

async function load(target=1){
  clearTimeout(timer)
  request?.abort()
  const current=request=new AbortController()
  busy.value=true
  error.value=''
  page.value=target
  try{
    const {data}=await api.get('/admin/documents',{
      signal:current.signal,
      params:{q:keyword.value.trim()||undefined,document_type:kind.value||undefined,
        status:status.value||undefined,page:target,page_size:pageSize}
    })
    if(current.signal.aborted) return
    if(data?.page!==target || data.page_size!==pageSize || !Number.isInteger(data.total) ||
      data.total<0 || !Array.isArray(data.items) || data.items.length>pageSize ||
      data.items.some((row:DocumentRow)=>!Number.isInteger(row?.id))) throw Error('单据列表格式异常，请重试。')
    if(target>1 && (target-1)*pageSize>=data.total){
      void load(Math.max(1,Math.ceil(data.total/pageSize)))
      return
    }
    rows.value=data.items
    total.value=data.total
  }catch(e){
    if(!current.signal.aborted) error.value=message(e)
  }finally{
    if(!current.signal.aborted) busy.value=false
  }
}
function search(){
  request?.abort()
  clearTimeout(timer)
  busy.value=true
  timer=setTimeout(()=>load(),300)
}
function reset(){
  keyword.value=kind.value=status.value=''
  void load()
}
onMounted(()=>load())
onUnmounted(()=>{clearTimeout(timer);request?.abort()})
</script>
<template>
<main class="wrap workspace">
  <div class="bar">
    <h1>单据台账</h1>
    <el-button class="end" :icon="Refresh" :loading="busy" @click="load(page)">刷新</el-button>
  </div>
  <section class="panel">
    <div class="filters">
      <el-input v-model="keyword" :maxlength="100" clearable :prefix-icon="Search" placeholder="搜索单号或往来单位"
        aria-label="搜索单据" @input="search" @keyup.enter="load()"/>
      <el-select v-model="kind" placeholder="全部类型" clearable filterable allow-create default-first-option
        aria-label="单据类型" @change="load()">
        <el-option v-for="t in types" :key="t" :value="t" :label="t"/>
      </el-select>
      <el-select v-model="status" placeholder="全部状态" clearable aria-label="确认状态" @change="load()">
        <el-option value="PENDING" label="待确认"/><el-option value="CONFIRMED" label="已确认"/>
      </el-select>
      <el-button @click="reset">重置</el-button>
    </div>
    <div v-if="busy" class="notice"><el-skeleton :rows="5" animated/></div>
    <div v-else-if="error" class="notice err" role="alert">{{error}} <button @click="load(page)">重试</button></div>
    <el-empty v-else-if="!rows.length" :description="keyword||kind||status?'没有匹配的单据':'暂无已录入的单据'"/>
    <template v-else>
      <div class="tablewrap">
        <table>
          <thead><tr><th>单号 / 类型</th><th>往来单位</th><th>单据日期</th><th class="num">合计（元）</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" @click="selected={id:row.id,edit:false}">
              <td><strong>{{row.document_no || '无单号 · #'+row.id}}</strong><small>{{row.document_type}}</small></td>
              <td>{{row.partner_name||'未填写'}}</td><td>{{row.document_date||'未填写'}}</td>
              <td class="num">{{money(row.total_amount)}}</td>
              <td><span class="badge" :class="{vip:row.status==='PENDING'}">{{statusName(row.status)}}</span></td>
              <td>
                <button class="link edit" :aria-label="'编辑单据 '+(row.document_no || row.id)" @click.stop="selected={id:row.id,edit:true}">编辑</button>
                <button class="link" :aria-label="'核对单据 '+(row.document_no || row.id)">核对 <ArrowRight class="icon"/></button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="bar">共 {{total}} 笔
        <el-pagination class="end" :current-page="page" :total="total" :page-size="pageSize" :pager-count="5"
          layout="prev, pager, next" hide-on-single-page @current-change="load"/>
      </footer>
    </template>
  </section>
  <p class="note">按录入顺序从新到旧排列。编辑只修改单据基本信息，不改变明细。</p>
  <DocumentReview v-if="selected" :key="selected.id" :id="selected.id" :edit="selected.edit"
    @refresh="load(page)" @close="selected=undefined"/>
</main>
</template>
<style scoped>
.notice{padding:24px;margin:0}
.notice button{text-decoration:underline}
td{white-space:nowrap}
td:first-child,td:nth-child(2){white-space:normal;overflow-wrap:anywhere;min-width:132px;max-width:240px}
td small{display:block;margin-top:3px}
.num{text-align:right;font-variant-numeric:tabular-nums}
tbody tr{cursor:pointer}
.edit{margin-right:14px;min-height:40px}
@media(max-width:760px){
  .filters .el-input{width:100%;max-width:none}
  .filters .el-select{min-width:96px}
  footer{flex-wrap:wrap;padding:12px}
  .el-pagination{max-width:100%;overflow:auto}
}
</style>
