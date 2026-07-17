<template>
  <div class="box" @click.native="onClick">{{ label }}</div>
</template>

<script>
export default {
  name: "LifecycleNative",
  data() {
    return { label: "ok" };
  },
  beforeDestroy() {
    this.label = "";
  },
  destroyed() {
    /* cleanup */
  },
  methods: {
    onClick() {
      this.label = "clicked";
    },
  },
};
</script>

<style scoped>
.box {
  color: #333;
}
</style>
