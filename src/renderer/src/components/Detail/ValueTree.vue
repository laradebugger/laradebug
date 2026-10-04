<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { ValueNode, ValueEntry, ValueProp } from '@shared/types'
import { summary } from '../../utils/valueTree'

// One node of the captured tree; children render only once opened
const props = withDefaults(
  defineProps<{ node: ValueNode; label?: string; depth?: number; open?: boolean }>(),
  { depth: 0, open: false }
)
const expanded = ref(props.open)

type Child = { key: string; node: ValueNode; vis?: string }
const children = computed<Child[]>(() => {
  const n = props.node
  if (n.t === 'array' || n.t === 'collection') {
    return n.items.map((e: ValueEntry) => ({ key: String(e.k), node: e.v }))
  }
  if (n.t === 'object') return n.props.map((p: ValueProp) => ({ key: p.n, node: p.v, vis: p.vis }))
  if (n.t === 'model') return n.attributes.map((p: ValueProp) => ({ key: p.n, node: p.v }))
  return []
})
const cut = computed(() => 'cut' in props.node && props.node.cut === true)
const total = computed(() => ('count' in props.node ? props.node.count : 0))
const branch = computed(() => children.value.length > 0 || cut.value)

const colour: Record<string, string> = {
  int: 'text-[var(--warning-color)]',
  float: 'text-[var(--warning-color)]',
  string: 'text-[var(--success-color)]',
  bool: 'text-[var(--info-color)]',
  null: 'theme-text-muted',
  date: 'text-[var(--info-color)]'
}

function childLabel(c: Child): string {
  return c.vis && c.vis !== 'public' ? `${c.vis} ${c.key}` : c.key
}
</script>

<template>
  <div class="font-mono text-xs leading-[22px]">
    <div class="flex items-start gap-1" :style="{ paddingLeft: `${depth * 14}px` }">
      <button
        v-if="branch"
        data-test="toggle"
        type="button"
        class="mt-[3px] flex h-4 w-4 flex-none items-center justify-center rounded theme-text-muted hover:theme-text-primary"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <ChevronRight class="h-3 w-3 transition-transform" :class="{ 'rotate-90': expanded }" />
      </button>
      <span v-else class="w-4 flex-none" />
      <span v-if="label !== undefined" class="theme-text-secondary">
        {{ label }}<span class="theme-text-muted">: </span>
      </span>
      <span
        class="min-w-0 break-all"
        :class="branch && expanded ? 'theme-text-muted' : (colour[node.t] ?? 'theme-text-primary')"
      >
        {{ summary(node) }}
      </span>
    </div>
    <template v-if="branch && expanded">
      <ValueTree
        v-for="c in children"
        :key="c.key"
        :node="c.node"
        :label="childLabel(c)"
        :depth="depth + 1"
      />
      <div
        v-if="cut"
        class="theme-text-muted"
        :style="{ paddingLeft: `${(depth + 1) * 14 + 20}px` }"
      >
        … {{ children.length.toLocaleString('en-US') }} of {{ total.toLocaleString('en-US') }}
      </div>
    </template>
  </div>
</template>
