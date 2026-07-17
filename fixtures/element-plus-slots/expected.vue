<template>
  <el-card>
    <template #header><div>标题</div></template>
    <el-drawer v-model="open">
      <template #footer><span>
        <el-button link size="small" @click="open = false">关</el-button>
      </span></template>
    </el-drawer>
    <el-table :data="rows">
      <el-table-column label="名">
        <template #default="{ row }">{{ row.name }}</template>
      </el-table-column>
    </el-table>
  </el-card>
</template>

<script>
export default {
  name: "ElementSlots",
  data() {
    return { open: false, rows: [{ name: "a" }] };
  },
};
</script>

<style scoped>
.wrap :deep(.el-card) {
  color: #333;
}
</style>
