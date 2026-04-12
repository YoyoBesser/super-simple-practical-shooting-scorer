import { useState, useRef, useEffect } from 'react'
import {
  View, Text, TextInput, Pressable, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native'
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { captureRef } from '../../utils/captureRef'
import * as Sharing from 'expo-sharing'
import { useStore } from '../../store/useStore'
import {
  computeHitFactor, computePoints, getShotsForTarget, totalExpectedShots,
  type Hits, type ShooterScore, type Stage, type Category, CATEGORIES,
} from '../../store/types'

type HitKey = keyof Hits

const HIT_BUTTONS: { key: HitKey; label: string; color: string }[] = [
  { key: 'A', label: 'A', color: '#2ecc71' },
  { key: 'C', label: 'C', color: '#f39c12' },
  { key: 'D', label: 'D', color: '#e74c3c' },
  { key: 'NSM', label: 'NS/M', color: '#8e44ad' },
]

const HIT_COLOR: Record<HitKey, string> = {
  A: '#2ecc71',
  C: '#f39c12',
  D: '#e74c3c',
  NSM: '#8e44ad',
}

function sequenceToHits(seq: HitKey[]): Hits {
  return seq.reduce(
    (acc, key) => ({ ...acc, [key]: acc[key] + 1 }),
    { A: 0, C: 0, D: 0, NSM: 0 } as Hits
  )
}

function hitsToSequence(hits: Hits): HitKey[] {
  return [
    ...Array(hits.A).fill('A' as HitKey),
    ...Array(hits.C).fill('C' as HitKey),
    ...Array(hits.D).fill('D' as HitKey),
    ...Array(hits.NSM).fill('NSM' as HitKey),
  ]
}

function jerusalemTimestamp(): string {
  return new Date().toLocaleString('en-GB', {
    timeZone: 'Asia/Jerusalem',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

// ── Export ticker (used inside ExportView) ────────────────────────────────────
function ExportTicker({ stage, sequence, grouped, compact = false }: {
  stage: Stage; sequence: HitKey[]; grouped: boolean; compact?: boolean
}) {
  // compact mode: flat single row, no wrap, tiny text — used in podium where space is tight
  if (compact || !grouped) {
    return (
      <View style={[es.tickerRow, compact && es.tickerRowCompact]}>
        {sequence.map((key, i) => (
          <Text key={i} style={[es.tickerLetter, compact && es.tickerLetterCompact, { color: HIT_COLOR[key] }]}>
            {key === 'NSM' ? 'M' : key}
          </Text>
        ))}
      </View>
    )
  }
  const groups: HitKey[][] = []
  let offset = 0
  for (let i = 0; i < stage.numTargets; i++) {
    const count = getShotsForTarget(stage, i)
    groups.push(sequence.slice(offset, offset + count))
    offset += count
  }
  return (
    <View style={es.tickerRow}>
      {groups.map((grp, gi) => {
        const expected = getShotsForTarget(stage, gi)
        const borderColor = grp.length === 0 ? '#333' : grp.length < expected ? '#f39c12' : '#2ecc71'
        return (
          <View key={gi} style={[es.tickerGroup, { borderColor }]}>
            {grp.length === 0
              ? Array.from({ length: expected }).map((_, si) => (
                  <Text key={si} style={es.tickerPlaceholder}>·</Text>
                ))
              : grp.map((key, ki) => (
                  <Text key={ki} style={[es.tickerLetter, { color: HIT_COLOR[key] }]}>
                    {key === 'NSM' ? 'M' : key}
                  </Text>
                ))
            }
          </View>
        )
      })}
    </View>
  )
}

// ── Export podium (classic 2-1-3 layout with medal colors) ───────────────────
const MEDALS = [
  { rank: 1, color: '#F4C130', blockH: 54 }, // gold — center, tallest
  { rank: 2, color: '#A8B4BE', blockH: 38 }, // silver — left
  { rank: 3, color: '#C17F3C', blockH: 24 }, // bronze — right
]
// Classic podium display order: silver(left) → gold(center) → bronze(right)
const PODIUM_ORDER = [1, 0, 2] // indices into MEDALS

function ExportPodium({
  stage,
  scores,
  hasTargets,
}: {
  stage: Stage
  scores: ShooterScore[]
  hasTargets: boolean
}) {
  return (
    <View style={ep.stage}>
      {PODIUM_ORDER.map((mi) => {
        const { rank, color, blockH } = MEDALS[mi]
        const score = scores[mi]
        if (!score) return <View key={rank} style={ep.col} />
        const seq = score.sequence ? (score.sequence as HitKey[]) : hitsToSequence(score.hits)
        return (
          <View key={rank} style={ep.col}>
            <View style={[ep.card, { borderColor: color }]}>
              <Text style={[ep.medal]}>{rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉'}</Text>
              <Text style={ep.name} numberOfLines={2}>{score.shooterName}</Text>
              <Text style={[ep.hf, { color }]}>
                {computeHitFactor(score.hits, score.time).toFixed(2)}
              </Text>
              {seq.length > 0 && (
                <View style={[ep.tickerWrap, { backgroundColor: color + '28' }]}>
                  <ExportTicker stage={stage} sequence={seq} grouped={hasTargets} compact />
                </View>
              )}
            </View>
            <View style={[ep.block, { height: blockH, backgroundColor: color }]} />
          </View>
        )
      })}
    </View>
  )
}

// ── Export view (rendered off-screen, captured as PNG) ────────────────────────
function ExportView({
  stage,
  sections,
  timestamp,
}: {
  stage: Stage
  sections: { title: string; data: ShooterScore[] }[]
  timestamp: string
}) {
  const hasTargets = stage.numTargets > 0 && stage.shotsPerTarget > 0
  return (
    <View style={es.root}>
      <Text style={es.title}>{stage.name}</Text>
      <Text style={es.subtitle}>Leaderboard · {timestamp}</Text>

      {/* ── Podium — one per category ── */}
      {sections.map(({ title, data }) => {
        const nonDq = data.filter((sc) => !sc.dq)
        if (nonDq.length === 0) return null
        return (
          <View key={`pod-${title}`} style={es.podiumSection}>
            <Text style={es.podiumCatLabel}>{title}</Text>
            <ExportPodium stage={stage} scores={nonDq} hasTargets={hasTargets} />
          </View>
        )
      })}

      {sections.map(({ title, data }) => (
        <View key={title} style={es.section}>
          <Text style={es.catHeader}>{title}</Text>
          {data.map((item, index) => {
            const scoreHf = computeHitFactor(item.hits, item.time)
            const pts = computePoints(item.hits)
            const seq = item.sequence ? (item.sequence as HitKey[]) : hitsToSequence(item.hits)
            return (
              <View key={item.id} style={[es.row, item.dq && es.rowDq]}>
                <Text style={es.rowRank}>#{index + 1}</Text>
                <View style={es.rowBody}>
                  <Text style={es.rowName}>{item.shooterName}</Text>
                  {!item.dq && seq.length > 0 && <ExportTicker stage={stage} sequence={seq} grouped={hasTargets} />}
                  {item.dq ? (
                    <Text style={es.rowDqDetail}>Disqualified</Text>
                  ) : (
                    <Text style={es.rowDetail}>
                      {item.time.toFixed(2)}s · {pts}pts · A{item.hits.A} C{item.hits.C} D{item.hits.D} M{item.hits.NSM}
                    </Text>
                  )}
                </View>
                {item.dq ? (
                  <Text style={es.rowDqBadge}>DQ 🍕</Text>
                ) : (
                  <Text style={es.rowHf}>{scoreHf.toFixed(2)}</Text>
                )}
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}

// ── Main screen ───────────────────────────────────────────────────────────────
export default function StageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const navigation = useNavigation()
  const stage = useStore((s) => s.stages.find((st) => st.id === id))
  const addScore = useStore((s) => s.addScore)
  const deleteScore = useStore((s) => s.deleteScore)
  const updateScore = useStore((s) => s.updateScore)

  const router = useRouter()
  const [shooterName, setShooterName] = useState('')
  const [time, setTime] = useState('')
  const [sequence, setSequence] = useState<HitKey[]>([])
  const [category, setCategory] = useState<Category>('Production')
  const [editingScoreId, setEditingScoreId] = useState<string | null>(null)
  const [dqConfirmName, setDqConfirmName] = useState<string | null>(null)
  const timeRef = useRef<TextInput>(null)
  const exportRef = useRef<View>(null)

  useEffect(() => {
    if (!stage) return
    navigation.setOptions({
      title: stage.name,
      headerLeft: () => (
        <Pressable onPress={() => router.push('/')} style={s.backBtn}>
          <Text style={s.backBtnText}>‹ Stages</Text>
        </Pressable>
      ),
    })
  }, [stage?.name])

  if (!stage) {
    return (
      <View style={s.center}>
        <Text style={s.empty}>Stage not found.</Text>
      </View>
    )
  }

  const totalExpected =
    Number.isFinite(stage.numTargets) && Number.isFinite(stage.shotsPerTarget) && stage.numTargets > 0
      ? totalExpectedShots(stage)
      : null

  function addHit(key: HitKey) {
    setSequence((seq) => [...seq, key])
  }

  function backspace() {
    setSequence((seq) => seq.slice(0, -1))
  }

  function resetForm() {
    setShooterName('')
    setTime('')
    setSequence([])
    setCategory('Production')
    setEditingScoreId(null)
  }

  function loadForEdit(item: ShooterScore) {
    setEditingScoreId(item.id)
    setShooterName(item.shooterName)
    setTime(item.dq ? '' : String(item.time))
    setSequence(item.dq ? [] : (item.sequence ? (item.sequence as HitKey[]) : hitsToSequence(item.hits)))
    setCategory(item.category ?? 'Production')
  }

  function handleDqPress() {
    const name = shooterName.trim()
    if (!name) return
    setDqConfirmName(name)
  }

  function handleDqConfirm() {
    const name = dqConfirmName!
    const zeroHits: Hits = { A: 0, C: 0, D: 0, NSM: 0 }
    if (editingScoreId) {
      updateScore(id, editingScoreId, { shooterName: name, time: 0, hits: zeroHits, sequence: [], category, dq: true })
    } else {
      addScore(id, { shooterName: name, time: 0, hits: zeroHits, sequence: [], category, dq: true })
    }
    setDqConfirmName(null)
    resetForm()
  }

  function handleSave() {
    const name = shooterName.trim()
    const t = parseFloat(time.replace(/[; ]/g, '.'))
    if (!name || isNaN(t) || t <= 0) return
    const hits = sequenceToHits(sequence)
    if (editingScoreId) {
      updateScore(id, editingScoreId, { shooterName: name, time: t, hits, sequence, category })
    } else {
      addScore(id, { shooterName: name, time: t, hits, sequence, category })
    }
    resetForm()
  }

  async function handleExport() {
    if (!stage) return
    const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).replace(/-/g, '')
    const slug = stage.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const filename = `${date}-${slug}.png`
    try {
      if (Platform.OS === 'web') {
        const { toPng } = await import('html-to-image')
        const dataUrl = await toPng(exportRef.current as unknown as HTMLElement, {
          style: { position: 'static', left: '0', top: '0' },
        })
        const link = document.createElement('a')
        link.href = dataUrl
        link.download = filename
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
      } else {
        const uri = await captureRef(exportRef, { format: 'png', quality: 1 })
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Export Leaderboard' })
      }
    } catch (e) {
      console.error('Export failed', e)
    }
  }

  const hits = sequenceToHits(sequence)
  const points = computePoints(hits)
  const parsedTime = parseFloat(time.replace(/[; ]/g, '.'))
  const hf = !isNaN(parsedTime) && parsedTime > 0 ? computeHitFactor(hits, parsedTime) : null
  const canSave = shooterName.trim().length > 0 && !isNaN(parsedTime) && parsedTime > 0

  const counterColor =
    totalExpected == null ? '#888' :
    sequence.length === totalExpected ? '#2ecc71' :
    sequence.length > totalExpected ? '#e63946' : '#888'

  const editingScore = editingScoreId ? stage.scores.find((sc) => sc.id === editingScoreId) : null
  const isEditingDq = editingScore?.dq === true

  const sections = CATEGORIES.flatMap((cat) => {
    const catScores = stage.scores
      .filter((sc) => (sc.category ?? 'Production') === cat)
      .sort((a, b) => {
        if (a.dq && !b.dq) return 1
        if (!a.dq && b.dq) return -1
        return computeHitFactor(b.hits, b.time) - computeHitFactor(a.hits, a.time)
      })
    return catScores.length > 0 ? [{ title: cat, data: catScores }] : []
  })

  const totalScores = stage.scores.length

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>

      {/* ── Entry panel (fixed, never scrolls) ── */}
      <View style={s.panel}>
        <View style={s.inputRow}>
          <TextInput
            style={[s.input, { flex: 2 }]}
            placeholder="Shooter name"
            placeholderTextColor="#555"
            value={shooterName}
            onChangeText={setShooterName}
            returnKeyType="next"
            onSubmitEditing={() => timeRef.current?.focus()}
          />
          <TextInput
            ref={timeRef}
            style={[s.input, { flex: 1 }]}
            placeholder="Time"
            placeholderTextColor="#555"
            value={time}
            onChangeText={setTime}
            keyboardType="decimal-pad"
            returnKeyType="done"
          />
        </View>

        <View style={s.categoryRow}>
          {CATEGORIES.map((cat) => (
            <Pressable
              key={cat}
              style={[s.catBtn, category === cat && s.catBtnActive]}
              onPress={() => setCategory(cat)}
            >
              <Text style={[s.catBtnText, category === cat && s.catBtnTextActive]}>{cat}</Text>
            </Pressable>
          ))}
        </View>

        <View style={s.hitRow}>
          {HIT_BUTTONS.map(({ key, label, color }) => (
            <Pressable
              key={key}
              style={({ pressed }) => [s.hitBtn, { backgroundColor: color }, pressed && s.pressed]}
              onPress={() => addHit(key)}
            >
              <Text style={s.hitBtnLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={s.previewText}>
          {sequence.length} hit{sequence.length !== 1 ? 's' : ''} · {points} pts
          {hf !== null ? `  ·  HF ${hf.toFixed(2)}` : ''}
        </Text>

        <View style={s.tapeBox}>
          <View style={s.tapeMain}>
            {totalExpected != null && stage.numTargets > 0
              ? (() => {
                  const groups: HitKey[][] = []
                  let offset = 0
                  for (let i = 0; i < stage.numTargets; i++) {
                    const count = getShotsForTarget(stage, i)
                    groups.push(sequence.slice(offset, offset + count))
                    offset += count
                  }
                  if (sequence.length > totalExpected) {
                    groups.push(sequence.slice(totalExpected))
                  }
                  return (
                    <View style={s.groupsRow}>
                      {groups.map((grp, gi) => {
                        const expected = gi < stage.numTargets ? getShotsForTarget(stage, gi) : 0
                        const borderColor =
                          grp.length === 0 ? '#333' :
                          grp.length < expected ? '#f39c12' : '#2ecc71'
                        return (
                          <View key={gi} style={[s.targetGroup, { borderColor }]}>
                            {grp.length === 0
                              ? Array.from({ length: expected }).map((_, si) => (
                                  <Text key={si} style={s.groupPlaceholder}>·</Text>
                                ))
                              : grp.map((key, ki) => (
                                  <Text key={ki} style={[s.tapeLetter, { color: HIT_COLOR[key] }]}>
                                    {key === 'NSM' ? 'M' : key}
                                  </Text>
                                ))
                            }
                          </View>
                        )
                      })}
                    </View>
                  )
                })()
              : (
                <View style={s.tapeLetters}>
                  {sequence.length === 0
                    ? <Text style={s.tapePlaceholder}>tap buttons to record hits…</Text>
                    : sequence.map((key, i) => (
                        <Text key={i} style={[s.tapeLetter, { color: HIT_COLOR[key] }]}>
                          {key === 'NSM' ? 'M' : key}
                        </Text>
                      ))
                  }
                </View>
              )
            }
            <Text style={[s.counter, { color: counterColor }]}>
              {sequence.length}{totalExpected != null ? ` / ${totalExpected}` : ''}
            </Text>
          </View>
          <Pressable
            style={[s.backspaceBtn, sequence.length === 0 && s.backspaceBtnDisabled]}
            onPress={backspace}
            disabled={sequence.length === 0}
          >
            <Text style={s.backspaceBtnText}>⌫</Text>
          </Pressable>
        </View>

        <View style={s.saveRow}>
          {editingScoreId && (
            <Pressable style={s.cancelBtn} onPress={resetForm}>
              <Text style={s.cancelBtnText}>Cancel</Text>
            </Pressable>
          )}
          {editingScoreId && (
            <Pressable style={s.deleteBtn} onPress={() => { deleteScore(id, editingScoreId); resetForm() }}>
              <Text style={s.deleteBtnText}>Delete</Text>
            </Pressable>
          )}
          {!isEditingDq && (
            <Pressable
              style={[s.dqBtn, !shooterName.trim() && s.dqBtnDisabled]}
              onPress={handleDqPress}
              disabled={!shooterName.trim()}
            >
              <Text style={s.dqBtnText}>DQ</Text>
            </Pressable>
          )}
          <Pressable
            style={[s.saveBtn, !canSave && s.saveBtnDisabled, editingScoreId ? { flex: 1 } : {}]}
            onPress={handleSave}
            disabled={!canSave}
          >
            <Text style={s.saveBtnText}>
              {editingScoreId ? (isEditingDq ? 'Remove DQ' : 'Update Score') : 'Save Score'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* ── Results (fills remaining space, columns side by side) ── */}
      {totalScores > 0 && (
        <View style={s.results}>
          <View style={s.resultsHeader}>
            <Text style={s.listHeader}>
              Results — {totalScores} shooter{totalScores !== 1 ? 's' : ''}
            </Text>
            <Pressable style={s.exportBtn} onPress={handleExport}>
              <Text style={s.exportBtnText}>Export PNG</Text>
            </Pressable>
          </View>
          <View style={s.columnsRow}>
            {sections.map(({ title, data }) => (
              <View key={title} style={s.column}>
                <View style={s.sectionHeader}>
                  <Text style={s.sectionTitle}>{title}</Text>
                  <Text style={s.sectionCount}>{data.length}</Text>
                </View>
                <ScrollView showsVerticalScrollIndicator={false}>
                  {data.map((item, index) => {
                    const scoreHf = computeHitFactor(item.hits, item.time)
                    const pts = computePoints(item.hits)
                    return (
                      <Pressable
                        key={item.id}
                        style={[
                          s.scoreRow,
                          editingScoreId === item.id && s.scoreRowEditing,
                          item.dq && s.scoreRowDq,
                        ]}
                        onPress={() => loadForEdit(item)}
                      >
                        <Text style={s.rank}>#{index + 1}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={s.scoreName}>{item.shooterName}</Text>
                          {item.dq ? (
                            <Text style={s.scoreDetail}>Disqualified</Text>
                          ) : (
                            <>
                              <Text style={s.scoreDetail}>{item.time.toFixed(2)}s · {pts}pts</Text>
                              <Text style={s.scoreDetail}>A{item.hits.A} C{item.hits.C} D{item.hits.D} M{item.hits.NSM}</Text>
                            </>
                          )}
                        </View>
                        {item.dq ? (
                          <Text style={s.dqBadge}>DQ 🍕</Text>
                        ) : (
                          <Text style={s.hfValue}>{scoreHf.toFixed(2)}</Text>
                        )}
                      </Pressable>
                    )
                  })}
                  <Text style={s.listHint}>Tap to edit</Text>
                </ScrollView>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Off-screen export view — always rendered when there are scores */}
      {totalScores > 0 && (
        <View
          ref={exportRef}
          collapsable={false}
          style={{ position: 'absolute', left: -2000, top: 0 }}
        >
          <ExportView
            stage={stage}
            sections={sections}
            timestamp={jerusalemTimestamp()}
          />
        </View>
      )}

      {/* DQ confirmation overlay */}
      {dqConfirmName !== null && (
        <View style={s.dqOverlay}>
          <View style={s.dqDialog}>
            <Text style={s.dqDialogTitle}>Disqualify shooter?</Text>
            <Text style={s.dqDialogMsg}>
              Are you sure you want to disqualify {dqConfirmName}?
            </Text>
            <View style={s.dqDialogBtns}>
              <Pressable style={s.dqDialogNo} onPress={() => setDqConfirmName(null)}>
                <Text style={s.dqDialogNoText}>No</Text>
              </Pressable>
              <Pressable style={s.dqDialogYes} onPress={handleDqConfirm}>
                <Text style={s.dqDialogYesText}>Yes, DQ</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}

    </KeyboardAvoidingView>
  )
}

// ── Entry panel styles ────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  empty: { color: '#666', fontSize: 16 },

  panel: { padding: 16, paddingBottom: 0 },

  inputRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  input: {
    backgroundColor: '#2a2a2a',
    color: '#fff',
    fontSize: 17,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minWidth: 0, // prevents HTML input's intrinsic size from overriding flex layout on web
  },

  categoryRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  catBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#3a3a3a',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  catBtnActive: { borderColor: '#e63946', backgroundColor: '#3a1a1a' },
  catBtnText: { color: '#555', fontSize: 13, fontWeight: '600' },
  catBtnTextActive: { color: '#e63946' },

  hitRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  hitBtn: {
    flex: 1,
    height: 72,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: { opacity: 0.75 },
  hitBtnLabel: { color: '#fff', fontSize: 24, fontWeight: '800' },

  previewText: { color: '#aaa', fontSize: 14, marginBottom: 8 },

  tapeBox: {
    flexDirection: 'row',
    backgroundColor: '#2a2a2a',
    borderRadius: 10,
    marginBottom: 12,
    overflow: 'hidden',
  },
  tapeMain: { flex: 1, padding: 10, justifyContent: 'space-between' },
  tapeLetters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    minHeight: 28,
    marginBottom: 6,
  },
  tapePlaceholder: { color: '#444', fontSize: 13 },
  tapeLetter: { fontSize: 20, fontWeight: '800', lineHeight: 24 },
  counter: { fontSize: 17, fontWeight: '700' },
  groupsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  targetGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 3,
    borderWidth: 1.5,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 3,
    minWidth: 28,
  },
  groupPlaceholder: { color: '#444', fontSize: 18, lineHeight: 24 },
  backspaceBtn: {
    backgroundColor: '#3a3a3a',
    justifyContent: 'center',
    alignItems: 'center',
    width: 64,
  },
  backspaceBtnDisabled: { opacity: 0.3 },
  backspaceBtnText: { color: '#fff', fontSize: 22 },

  saveRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  saveBtn: {
    flex: 1,
    backgroundColor: '#e63946',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveBtnDisabled: { backgroundColor: '#444' },
  saveBtnText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  cancelBtn: {
    backgroundColor: '#3a3a3a',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { color: '#aaa', fontSize: 16, fontWeight: '600' },
  deleteBtn: {
    backgroundColor: '#3a1a1a',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: { color: '#e63946', fontSize: 16, fontWeight: '600' },
  dqBtn: {
    backgroundColor: '#2d1a3a',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#8e44ad',
  },
  dqBtnDisabled: { opacity: 0.35 },
  dqBtnText: { color: '#8e44ad', fontSize: 16, fontWeight: '700' },

  // DQ confirmation overlay
  dqOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  dqDialog: {
    backgroundColor: '#2a2a2a',
    borderRadius: 14,
    padding: 24,
    width: '85%',
    maxWidth: 340,
    borderWidth: 1,
    borderColor: '#8e44ad',
  },
  dqDialogTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 10 },
  dqDialogMsg: { color: '#ccc', fontSize: 15, lineHeight: 22, marginBottom: 20 },
  dqDialogBtns: { flexDirection: 'row', gap: 10 },
  dqDialogNo: {
    flex: 1,
    backgroundColor: '#3a3a3a',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  dqDialogNoText: { color: '#aaa', fontSize: 15, fontWeight: '600' },
  dqDialogYes: {
    flex: 1,
    backgroundColor: '#8e44ad',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  dqDialogYesText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  results: { flex: 1, paddingHorizontal: 16, paddingTop: 4 },
  resultsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  listHeader: { color: '#888', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
  exportBtn: {
    borderWidth: 1,
    borderColor: '#3a3a3a',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  exportBtnText: { color: '#888', fontSize: 12, fontWeight: '600' },

  columnsRow: { flex: 1, flexDirection: 'row', gap: 8 },
  column: { flex: 1 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    marginBottom: 4,
  },
  sectionTitle: { color: '#666', fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, fontWeight: '700' },
  sectionCount: { color: '#555', fontSize: 11 },
  scoreRow: {
    backgroundColor: '#2a2a2a',
    borderRadius: 8,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  scoreRowEditing: { borderWidth: 1, borderColor: '#e63946' },
  scoreRowDq: { borderWidth: 1, borderColor: '#8e44ad' },
  rank: { color: '#555', fontSize: 13, width: 22 },
  scoreName: { color: '#fff', fontSize: 15, fontWeight: '600' },
  scoreDetail: { color: '#888', fontSize: 11, marginTop: 2 },
  hfValue: { color: '#e63946', fontSize: 20, fontWeight: '700' },
  dqBadge: { color: '#8e44ad', fontSize: 16, fontWeight: '700' },
  listHint: { color: '#444', fontSize: 11, textAlign: 'center', marginTop: 4, marginBottom: 8 },

  backBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  backBtnText: { color: '#fff', fontSize: 17 },
})

// ── Export view styles ────────────────────────────────────────────────────────
const es = StyleSheet.create({
  root: {
    backgroundColor: '#1a1a1a',
    padding: 28,
    width: 520,
  },
  title: { color: '#fff', fontSize: 24, fontWeight: '800', marginBottom: 4 },
  subtitle: { color: '#555', fontSize: 12, marginBottom: 20 },

  podiumSection: { marginBottom: 24 },
  podiumCatLabel: {
    color: '#e63946',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    marginBottom: 10,
  },

  section: { marginBottom: 20 },
  catHeader: {
    color: '#e63946',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    marginBottom: 8,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a2a',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 8,
    backgroundColor: '#2a2a2a',
    borderRadius: 8,
    padding: 12,
  },
  rowRank: { color: '#555', fontSize: 13, width: 26, paddingTop: 2 },
  rowBody: { flex: 1 },
  rowName: { color: '#fff', fontSize: 15, fontWeight: '700', marginBottom: 4 },
  rowDetail: { color: '#888', fontSize: 11, marginTop: 3 },
  rowHf: { color: '#e63946', fontSize: 22, fontWeight: '800' },
  rowDq: { borderWidth: 1.5, borderColor: '#8e44ad' },
  rowDqBadge: { color: '#8e44ad', fontSize: 18, fontWeight: '800' },
  rowDqDetail: { color: '#8e44ad', fontSize: 11, marginTop: 3 },
  tickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 3 },
  tickerRowCompact: { flexWrap: 'nowrap', gap: 1, overflow: 'hidden' },
  tickerLetterCompact: { fontSize: 8, lineHeight: 10 },
  tickerGroup: {
    flexDirection: 'row',
    gap: 2,
    borderWidth: 1.5,
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  tickerLetter: { fontSize: 13, fontWeight: '800', lineHeight: 17 },
  tickerPlaceholder: { color: '#444', fontSize: 13, lineHeight: 17 },
})

// ── Podium component styles ───────────────────────────────────────────────────
const ep = StyleSheet.create({
  // Row of 3 columns, bottom-aligned so podium blocks create stepped effect
  stage: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-end',
  },
  col: {
    flex: 1,
    alignItems: 'stretch',
  },
  card: {
    backgroundColor: '#222',
    borderWidth: 1.5,
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
    gap: 4,
  },
  medal: { fontSize: 22 },
  name: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 17,
  },
  hf: { fontSize: 20, fontWeight: '900' },
  tickerWrap: {
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  block: {
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  blockNum: { color: '#fff', fontSize: 22, fontWeight: '900' },
})
