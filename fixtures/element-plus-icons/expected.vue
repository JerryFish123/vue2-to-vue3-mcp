<template>
  <div>
    <el-button link :icon="Plus" />
    <el-icon><HomeFilled /></el-icon>
    <span>Element Plus</span>
  </div>
</template>

<script>
import { HomeFilled, Plus } from '@element-plus/icons-vue'
export default {
  components: { HomeFilled, Plus },
  name: "IconDemo",
};
</script>
