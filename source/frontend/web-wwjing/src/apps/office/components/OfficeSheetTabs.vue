<script setup>
defineProps({
  topics: { type: Array, default: () => [] },
  activeTopicId: { type: String, default: "" }
});

defineEmits(["select", "rename", "delete", "add"]);
</script>

<template>
  <div class="office-sheet-tabs">
    <button v-for="topic in topics" :key="topic.id" type="button" :class="{ 'is-active': topic.id === activeTopicId }" @click="$emit('select', topic)" @dblclick="$emit('rename', topic)" @contextmenu.prevent="$emit('delete', topic)">▦ {{ topic.name }}</button>
    <button type="button" class="add-sheet" title="新增页面" @click="$emit('add')">＋</button>
  </div>
</template>
