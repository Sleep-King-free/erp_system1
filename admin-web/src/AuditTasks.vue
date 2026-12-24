<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {Refresh,Search} from '@element-plus/icons-vue'
import {api,message,useSession} from './api'

interface Task {id:number;report_id:number;status:'PENDING';remark?:string|null}
const session=useSession()
const rows=ref<Task[]>([]), busy=ref(false), error=ref('')
const query=ref(''), page=ref(1), newest=ref(false)
const size=10
let controller:AbortController|undefined
const results=computed(()=>{
  const key=query.value.trim().replace(/^#\s*/, '')
  const matches=rows.value.filter(t=>String(t.id).includes(key) || String(t.report_id).includes(key))
  return newest.value ? matches.reverse() : matches
})
const visible=computed(()=>results.value.slice((page.value-1)*size,page.value*size))
watch([query,newest],()=>page.value=1)

function validId(id:unknown){
  return typeof id==='number' && Number.isSafeInteger(id) && id>0
}
async function load(){
  controller?.abort()
  const current=controller=new AbortController()
  const user=session.user
  busy.value=true
  error.value=''
  rows.value=[]
  try{
    if(user?.role!=='ADMIN') throw Error('仅管理员可查看待审核报告。')
    const {data}=await api.get<Task[]>('/audit/tasks',{signal:current.signal})
    if(current.signal.aborted || session.user!==user) return
    if(!Array.isArray(data) || data.some(t=>!t || !validId(t.id) || !validId(t.report_id) ||
      t.status!=='PENDING' || (t.remark!=null && typeof t.remark!=='string')) ||
      new Set(data.map(t=>t.id)).size!==data.length) {
      throw Error('待审核列表数据异常，请刷新重试。')
    }
    rows.value=data.slice().sort((a,b)=>a.id-b.id)
    page.value=Math.min(page.value,Math.max(1,Math.ceil(results.value.length/size)))
  }catch(e){
    if(!current.signal.aborted && session.user===user) error.value=message(e)
  }finally{
    if(!current.signal.aborted) busy.value=false
  }
}
onMounted(load)
onUnmounted(()=>controller?.abort())
</script>

<template>
  <main class="wrap workspace">
    <div class="bar">
      <h1>待审核报告</h1>
      <el-button class="end" :icon="Refresh" :loading="busy" @click="load">刷新</el-button>
    </div>
    <el-alert v-if="error" type="error" :title="error" :closable="false"/>
    <el-skeleton v-else-if="busy" :rows="6" animated/>
    <section v-else class="panel">
      <div class="filters">
        <el-input v-model="query" clearable :prefix-icon="Search" placeholder="搜索任务号或报告号" aria-label="搜索任务号或报告号"/>
        <el-select v-model="newest" aria-label="任务排序">
          <el-option label="任务号从小到大" :value="false"/>
          <el-option label="任务号从大到小" :value="true"/>
        </el-select>
        <strong class="end" aria-live="polite">待审核 {{rows.length}} 项</strong>
      </div>
      <div v-if="visible.length" class="tablewrap">
        <table aria-label="待审核任务">
          <thead><tr><th>任务号</th><th>报告号</th><th>状态</th><th>备注</th></tr></thead>
          <tbody>
            <tr v-for="task in visible" :key="task.id">
              <td>#{{task.id}}</td><td>#{{task.report_id}}</td>
              <td><span class="pending">待审核</span></td>
              <td>{{task.remark?.trim() || '—'}}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <el-empty v-else :description="rows.length?'没有匹配的任务':'暂无待审核报告'"/>
      <footer v-if="results.length" class="bar">
        共 {{results.length}} 项
        <el-pagination class="end" v-model:current-page="page" :page-size="size" :total="results.length"
          layout="prev, pager, next" :pager-count="5" hide-on-single-page/>
      </footer>
    </section>
    <p class="note">当前仅可查看任务清单。报告正文和原文依据暂不可用，尚未开放通过和驳回操作。</p>
  </main>
</template>

<style scoped>
table{min-width:0;table-layout:fixed}
td{overflow-wrap:anywhere}
.pending{display:inline-block;color:#83500f;background:#fff3d8;border-radius:6px;padding:2px 8px;white-space:nowrap}
.filters strong{font-size:14px;white-space:nowrap}
footer{flex-wrap:wrap}
@media(max-width:600px){
  td,th{padding:12px 6px;font-size:13px}
  .filters .el-input{max-width:none}
  footer{padding:12px}
  .end.el-pagination{max-width:100%;overflow:auto}
}
</style>
