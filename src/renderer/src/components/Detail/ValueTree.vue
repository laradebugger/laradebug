<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { ValueNode, ValueEntry, ValueProp } from '@shared/types'
import { summary, nodeHasMatch } from '../../utils/valueTree'
import { splitMatches } from '../../utils/highlight'

// One node of the captured tree; children render only once opened. With a `find` query the
// matches are marked and every branch that holds one is open.
const props = withDefaults(
  defineProps<{ node: ValueNode; label?: string; depth?: number; open?: boolean; find?: string }>(),
  { depth: 0, open: false, find: '' }
)
const expanded = ref(props.open)
const holdsMatch = computed(() => !!props.find.trim() && nodeHasMatch(props.node, props.find))
const isOpen = computed(() => expanded.value || holdsMatch.value)
const parts = (text: string) => splitMatches(text, props.find)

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
        :aria-expanded="isOpen"
        @click="expanded = !isOpen"
      >
        <ChevronRight class="h-3 w-3 transition-transform" :class="{ 'rotate-90': isOpen }" />
      </button>
      <span v-else class="w-4 flex-none" />
      <span v-if="label !== undefined" class="theme-text-secondary">
        <template v-for="(p, i) in parts(label)" :key="i"
          ><mark v-if="p.hit">{{ p.text }}</mark
          ><template v-else>{{ p.text }}</template></template
        ><span class="theme-text-muted">: </span>
      </span>
      <span
        class="min-w-0 break-all"
        :class="branch && isOpen ? 'theme-text-muted' : (colour[node.t] ?? 'theme-text-primary')"
      >
        <template v-for="(p, i) in parts(summary(node))" :key="i"
          ><mark v-if="p.hit">{{ p.text }}</mark
          ><template v-else>{{ p.text }}</template></template
        >
      </span>
    </div>
    <template v-if="branch && isOpen">
      <ValueTree
        v-for="c in children"
        :key="c.key"
        :node="c.node"
        :label="childLabel(c)"
        :depth="depth + 1"
        :find="find"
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
