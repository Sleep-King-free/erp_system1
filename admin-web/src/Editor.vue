<script setup lang="ts">
import {ref,reactive} from 'vue'
import {api,message,type Customer} from './api'
import {draft,changes,removeCustomer} from './customerActions'
const props=defineProps<{customer?:Customer; owners:{id:number;count:number}[]}>()
const emit=defineEmits<{close:[];saved:[text:string]}>()
const form=reactive(draft(props.customer))
const busy=ref(false), error=ref(''), deleting=ref(false), confirmName=ref('')
const fields=[
  ['name','客户名称',100],['contact','联系人',50],['phone','电话',20],
  ['industry','行业',100],['source','客户来源',100]
] as const
function close(){if(!busy.value) emit('close')}
async function submit(){
  if(busy.value) return
  busy.value=true
  error.value=''
  try {
    if(deleting.value && props.customer){
      await removeCustomer(api,props.customer,confirmName.value)
      emit('saved','已删除客户 '+props.customer.name)
    }else{
      const body=changes(form,props.customer)
      if(props.customer) await api.put('/customers/'+props.customer.id,body)
      else await api.post('/customers',body)
      emit('saved',(props.customer?'已更新客户 ':'已新增客户 ')+form.name.trim())
    }
  }catch(e){
    error.value=message(e)
    if(!(e instanceof Error) || e.name==='AxiosError') error.value+=' 请刷新列表确认结果后再试。'
  }finally{busy.value=false}
}
</script>
<template>
<el-drawer :model-value="true" :title="deleting?'删除客户':customer?'编辑客户':'新增客户'"
  size="min(480px,100%)" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy" @closed="close">
  <div v-if="deleting && customer" class="danger-zone">
    <h3>{{customer.name}} · #{{customer.id}}</h3>
    <p>删除后无法撤销。系统会先检查订单和聊天记录，如有关联则停止删除。</p>
    <label for="confirmName">请输入完整客户名称以确认</label>
    <el-input id="confirmName" :disabled="busy" v-model="confirmName" autocomplete="off"/>
  </div>
  <div v-else class="editor">
    <div v-for="[key,title,max] in fields" :key="key">
      <label :for="'field-'+key">{{title}}{{key==='name'?'（必填）':''}}</label>
      <el-input :id="'field-'+key" :disabled="busy" v-model="form[key]" :maxlength="max" :placeholder="'请输入'+title" />
    </div>
    <label>归属业务员（必选）</label>
    <el-select aria-label="归属业务员" :disabled="busy" v-model="form.owner_id" placeholder="请选择业务员编号">
      <el-option v-for="o in owners" :key="o.id" :value="o.id" :label="'业务员 #'+o.id" />
    </el-select>
    <p class="note">仅列出已有客户的业务员。变更归属会改变业务员对该客户的访问权限。</p>
    <label>重要性等级</label>
    <el-select aria-label="重要性等级" :disabled="busy" v-model="form.importance_level">
      <el-option value="普通" label="普通"/><el-option value="VIP" label="VIP"/>
    </el-select>
    <button v-if="customer" class="danger-link" :disabled="busy" @click="error='';deleting=true">删除客户</button>
  </div>
  <template #footer>
    <p class="editor-error" role="alert" v-if="error">{{error}}</p>
    <el-button :disabled="busy" @click="deleting?(deleting=false,error='',confirmName=''):close()">{{deleting?'返回编辑':'取消'}}</el-button>
    <el-button v-if="deleting" type="danger" :disabled="!confirmName || confirmName!==customer?.name" :loading="busy" @click="submit">确认删除</el-button>
    <el-button v-else type="primary" :loading="busy" @click="submit">保存客户</el-button>
  </template>
</el-drawer>
</template>
<style scoped>
.editor label,.danger-zone label{margin:14px 0 5px}
.editor .note{margin-top:6px}
.danger-link,.editor-error{color:#ab302a}
.danger-link{margin-top:24px}
.editor-error{margin-bottom:16px;text-align:left;line-height:1.6}
.danger-zone p{margin:12px 0;color:#76421c}
</style>
