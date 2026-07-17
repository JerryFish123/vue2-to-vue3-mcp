<template>
  <div>{{ title }}</div>
</template>

<script>
export default {
  name: "ChildrenBlocked",
  computed: {
    title() {
      return this.$children.length ? "has" : "none";
    },
  },
};
</script>
