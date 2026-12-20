<script setup lang="ts">
import {computed, onMounted, ref} from 'vue'
import {api, message} from './api'

interface Tag {id:number; name:string; category?:string|null}
defineEmits<{close:[]}>()
const tags=ref<Tag[]>([])
const keyword=ref(''), busy=ref(false), error=ref('')
const filtered=computed(()=>{
  const q=keyword.value.trim().toLowerCase()
  return tags.value.filter(tag=>[tag.name,tag.category].some(s=>s?.toLowerCase().includes(q)))
})
async function load(){
  busy.value=true
  error.value=''
  try{
    const {data}=await api.get<Tag[]>('/tags')
    if(!Array.isArray(data)) throw Error('标签数据格式异常')
    tags.value=data
  }catch(e){error.value=message(e)}
  finally{busy.value=false}
}
onMounted(load)
</script>

<template>
  <el-drawer :model-value="true" title="标签字典" size="min(460px,100%)" @closed="$emit('close')">
    <el-input v-model="keyword" clearable placeholder="搜索标签名称或分类" aria-label="搜索标签"/>
    <p v-if="error" class="err">{{error}} <button @click="load">重试</button></p>
    <el-skeleton v-else-if="busy" animated/>
    <el-empty v-else-if="!filtered.length" :description="tags.length?'没有匹配的标签':'暂无标签'"/>
    <div v-else v-for="tag in filtered" :key="tag.id" class="record bar">
      <strong>{{tag.name}}</strong><small class="end">{{tag.category||'未分类'}}</small>
    </div>
  </el-drawer>
</template>
