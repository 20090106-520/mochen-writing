import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { normalizeSceneCards, type SceneCard } from "@mochen/contracts";
import { useBookFileData } from "../composables/useBookFileData";

function newId(): string {
  return `scene_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
function blank(chapter: string): SceneCard {
  const now = Date.now();
  return {
    id: newId(),
    chapter,
    title: "未命名场景",
    viewpoint: "",
    location: "",
    want: "",
    obstacle: "",
    hiddenInfo: "",
    change: "",
    consequence: "",
    carryIn: "",
    knownFacts: "",
    unresolved: "",
    newConsequences: "",
    entryState: "",
    exitState: "",
    consequenceItems: [],
    functionTags: [],
    status: "planned",
    createdAt: now,
    updatedAt: now,
    sortOrder: now
  };
}

export const useSceneCardStore = defineStore("scene-cards", () => {
  const cards = ref<SceneCard[]>([]);
  const { saveError } = useBookFileData<SceneCard[]>({
    key: "scene-cards",
    data: cards,
    empty: () => [],
    normalize: normalizeSceneCards
  });
  const cardsOf = (chapter: string | null) =>
    computed(() =>
      chapter === null ? [] : cards.value.filter((card) => card.chapter === chapter)
    );
  function add(chapter: string): SceneCard {
    const card = blank(chapter);
    cards.value.push(card);
    return card;
  }
  function update(id: string, patch: Partial<SceneCard>): void {
    const card = cards.value.find((item) => item.id === id);
    if (card) Object.assign(card, patch, { updatedAt: Date.now() });
  }
  function remove(id: string): void {
    cards.value = cards.value.filter((card) => card.id !== id);
  }
  function reorder(chapter: string, fromId: string, toId: string): void {
    const items = cards.value
      .filter((card) => card.chapter === chapter)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const from = items.findIndex((card) => card.id === fromId);
    const to = items.findIndex((card) => card.id === toId);
    if (from < 0 || to < 0 || from === to) return;
    const [moved] = items.splice(from, 1);
    if (!moved) return;
    items.splice(to, 0, moved);
    items.forEach((card, index) => {
      card.sortOrder = index;
      card.updatedAt = Date.now();
    });
  }
  return { cards, saveError, cardsOf, add, update, remove, reorder };
});
