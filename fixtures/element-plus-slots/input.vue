<template>
  <el-card>
    <div slot="header">标题</div>
    <el-drawer :visible.sync="open">
      <span slot="footer">
        <el-button type="text" size="mini" @click="open = false">关</el-button>
      </span>
    </el-drawer>
    <el-table :data="rows">
      <el-table-column label="名">
        <template slot-scope="{ row }">{{ row.name }}</template>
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
.wrap ::v-deep .el-card {
  color: #333;
}
</style>
