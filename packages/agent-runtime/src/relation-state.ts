/**
 * 关系在第几章是什么样（2026-11-26 随章变化）。
 *
 * 实现已下沉到 `@mochen/contracts`：正文装配与渲染层的关系图必须读同一份判据，
 * 否则图上已经翻脸、上下文还写盟友。这里只保留原来的导入路径，避免调用方大搬家。
 */
export { relationStateAt } from "@mochen/contracts";
export type { RelationChapter, RelationState } from "@mochen/contracts";
