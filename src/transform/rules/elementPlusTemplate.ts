import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Element UI → Element Plus 模板/样式层常见 1:1 兼容改写。
 * 插槽：非 <template> 上的 slot/#slot 必须包一层 <template #name>。
 */
export const elementPlusTemplateRule: TransformRule = {
  ruleId: "ui.element_plus_template",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    const bump = (before: string, after: string, offset: number, rationale: string) => {
      if (before === after) return after;
      changes.push({
        ruleId: "ui.element_plus_template",
        file: ctx.relativePath,
        range: { start: offset, end: offset + before.length },
        before,
        after,
        rationale,
        risk: "low",
        uiImpact: "none",
        businessImpact: "none",
      });
      return after;
    };

    content = content.replace(
      /:visible\.sync\s*=\s*(["'`][^"'`]+["'`])/g,
      (match, expr: string, offset: number) =>
        bump(match, `v-model=${expr}`, offset, "Element Plus: visible.sync → v-model"),
    );

    // el-menu-item 内 <span slot="title"> → 去掉 slot
    content = content.replace(
      /<(span|i)([^>]*?)\sslot\s*=\s*["']title["']([^>]*)>/gi,
      (match, tag: string, pre: string, post: string, offset: number) => {
        const after = `<${tag}${pre}${post}>`.replace(/\s{2,}/g, " ");
        return bump(match, after, offset, "Element Plus menu: 去掉 slot=title");
      },
    );

    // <template slot="name"> → <template #name>
    content = content.replace(
      /<template([^>]*?)\sslot\s*=\s*["']([\w-]+)["']([^>]*)>/gi,
      (match, pre: string, name: string, post: string, offset: number) => {
        const after = `<template${pre} #${name}${post}>`.replace(/\s{2,}/g, " ");
        return bump(match, after, offset, `template slot=${name} → #${name}`);
      },
    );

    // <div slot="header">...</div> → <template #header><div>...</div></template>
    content = content.replace(
      /<(div|span)([^>]*?)\sslot\s*=\s*["']([\w-]+)["']([^>]*)>([\s\S]*?)<\/\1>/gi,
      (match, tag: string, pre: string, name: string, post: string, inner: string, offset: number) => {
        if (name === "title") return match;
        const innerTag = `<${tag}${pre}${post}>`.replace(/\s{2,}/g, " ");
        const after = `<template #${name}>${innerTag}${inner}</${tag}></template>`;
        return bump(match, after, offset, `${tag} slot=${name} → template #${name}`);
      },
    );

    // 修复错误产物：<div #header> / <span #footer>
    content = content.replace(
      /<(div|span)([^>]*?)\s#(header|footer|extra)([^>]*)>([\s\S]*?)<\/\1>/gi,
      (match, tag: string, pre: string, name: string, post: string, inner: string, offset: number) => {
        const innerTag = `<${tag}${pre}${post}>`.replace(/\s{2,}/g, " ");
        const after = `<template #${name}>${innerTag}${inner}</${tag}></template>`;
        return bump(match, after, offset, `fix invalid #${name} on ${tag}`);
      },
    );

    content = content.replace(
      /slot-scope\s*=\s*(["'`])([^"'`]+)\1/g,
      (match, q: string, body: string, offset: number) =>
        bump(match, `#default=${q}${body}${q}`, offset, "Vue3: slot-scope → #default"),
    );

    content = content.replace(
      /size\s*=\s*["']mini["']/g,
      (match, offset: number) =>
        bump(match, 'size="small"', offset, "Element Plus: mini → small"),
    );

    content = content.replace(
      /(<el-button\b[^>]*?)\btype\s*=\s*["']text["']/g,
      (match, head: string, offset: number) =>
        bump(`${head}type="text"`, `${head}link`, offset, "Element Plus: type=text → link"),
    );

    content = content.replace(
      /::v-deep\s+(\.[A-Za-z0-9_-]+)/g,
      (match, sel: string, offset: number) =>
        bump(match, `:deep(${sel})`, offset, "Vue3: ::v-deep → :deep()"),
    );

    content = content.replace(
      /\/deep\/\s+(\.[A-Za-z0-9_-]+)/g,
      (match, sel: string, offset: number) =>
        bump(match, `:deep(${sel})`, offset, "Vue3: /deep/ → :deep()"),
    );

    return { content, changes, unresolved: [] };
  },
};
