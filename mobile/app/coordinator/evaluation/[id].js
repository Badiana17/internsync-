// OJT Evaluation Form for one student: rate the 20 job factors (1-5), save as
// a draft or submit, and share the filled-in PDF of the school's form.
// Name, course, company and dates are pre-filled by the server.
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { api, describeError, downloadFile } from '../../../src/api';
import { useLoad } from '../../../src/useLoad';
import { confirm } from '../../../src/confirm';
import { formatDateTime, pickerToYmd, ymdToPicker } from '../../../src/time';
import DateTimeField from '../../../src/components/DateTimeField';
import { Button, Card, Field, InfoRow, Loading, Muted, Notice, Screen, Subtitle, Title } from '../../../src/components/ui';
import { colors, radius, spacing } from '../../../src/theme';

// Same scoring as the server (services/evaluation.js), so totals update while rating.
function summarize(areas, gradeTable, ratings) {
  let start = 0;
  const scores = areas.map((a) => {
    const own = ratings.slice(start, start + a.items.length);
    start += a.items.length;
    return { score: own.reduce((s, r) => s + (r ?? 0), 0), max: a.items.length * 5 };
  });
  const rated = ratings.filter((r) => r != null).length;
  const total = scores.reduce((s, a) => s + a.score, 0);
  const grade = rated === ratings.length ? gradeTable.find((g) => total >= g.min)?.grade : null;
  return { scores, rated, total, grade };
}

const toForm = (e) => ({
  ratings: e.ratings,
  period_from: e.period_from,
  period_to: e.period_to,
  cooperating_office: e.cooperating_office ?? '',
  rater_position: e.rater_position ?? '',
  comments: e.comments ?? '',
});

export default function Evaluation() {
  const { id } = useLocalSearchParams();
  const { data, error, loading, reload } = useLoad(() => api(`/students/${id}/evaluation`));

  if (loading) return <Loading />;
  if (!data) return <Screen><Notice type="error">{error}</Notice><Button title="Try again" onPress={reload} /></Screen>;
  return <EvaluationForm key={String(id)} id={id} data={data} reload={reload} />;
}

function EvaluationForm({ id, data, reload }) {
  const { student, form: paper, evaluation } = data;
  const [form, setForm] = useState(() => toForm(evaluation));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(null); // null | 'save' | 'submit' | 'pdf'
  const [message, setMessage] = useState(null);
  const processing = useRef(false);
  const submitted = evaluation.status === 'submitted';
  const sum = summarize(paper.areas, paper.grade_table, form.ratings);

  function change(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
    setDirty(true);
    setMessage(null);
  }
  function rate(index, value) {
    change('ratings', form.ratings.map((r, i) => (i === index ? value : r)));
  }

  async function save(submit) {
    if (processing.current) return;
    processing.current = true;
    try {
      if (submit && !submitted) {
        const ok = await confirm('Submit evaluation?', `Total ${sum.total}/100, grade equivalent ${sum.grade}.`, 'Submit');
        if (!ok) return;
      }
      setBusy(submit ? 'submit' : 'save');
      setMessage(null);
      const res = await api(`/students/${id}/evaluation`, {
        method: 'PUT',
        body: {
          ...form,
          period_from: form.period_from || null,
          period_to: form.period_to || null,
          submit,
        },
      });
      setForm(toForm(res.evaluation));
      setDirty(false);
      setMessage({ type: 'success', text: res.evaluation.status === 'submitted' ? 'Evaluation submitted.' : 'Draft saved.' });
      reload();
    } catch (err) {
      setMessage({ type: 'error', text: describeError(err) });
    } finally {
      processing.current = false;
      setBusy(null);
    }
  }

  async function sharePdf() {
    if (processing.current) return;
    processing.current = true;
    setBusy('pdf');
    setMessage(null);
    try {
      const uri = await downloadFile(`/students/${id}/evaluation/pdf`, `OJT-Evaluation_${student.student_no}.pdf`);
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.');
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'OJT Evaluation Form' });
    } catch (err) {
      setMessage({ type: 'error', text: describeError(err) });
    } finally {
      processing.current = false;
      setBusy(null);
    }
  }

  let index = 0; // position of each item in the 20 ratings
  return (
    <Screen>
      <Stack.Screen options={{ title: 'OJT Evaluation' }} />

      <Card>
        <Title>{student.full_name}</Title>
        <InfoRow label="Course" value={student.program} />
        {submitted ? (
          <Notice type="success">Submitted {formatDateTime(evaluation.submitted_at)}</Notice>
        ) : (
          <Notice type="warning">{evaluation.exists ? 'Draft: not submitted yet' : 'Not started yet'}</Notice>
        )}
        <Muted>Only authorized staff can view this evaluation.</Muted>
      </Card>

      <Card>
        <Subtitle>Form details</Subtitle>
        <Field label="Cooperating office" value={form.cooperating_office} onChangeText={(v) => change('cooperating_office', v)} editable={!busy} />
        <DateTimeField
          label="Inclusive date: From"
          value={ymdToPicker(form.period_from || pickerToYmd(new Date()))}
          onChange={(d) => change('period_from', pickerToYmd(d))}
          disabled={!!busy}
        />
        <DateTimeField
          label="Inclusive date: To"
          value={ymdToPicker(form.period_to || pickerToYmd(new Date()))}
          onChange={(d) => change('period_to', pickerToYmd(d))}
          disabled={!!busy}
        />
        <Field label="Your position" value={form.rater_position} onChangeText={(v) => change('rater_position', v)} editable={!busy} />
      </Card>

      <Muted style={styles.center}>5 Excellent · 4 Very Good · 3 Good · 2 Poor · 1 Needs Improvement</Muted>

      {paper.areas.map((area, a) => (
        <Card key={area.title}>
          <View style={styles.areaHead}>
            <Subtitle style={styles.flex}>Area {a + 1}. {area.title}</Subtitle>
            <Text style={styles.areaScore}>{sum.scores[a].score}/{sum.scores[a].max}</Text>
          </View>
          {area.items.map((item) => {
            const i = index++;
            return (
              <View key={item} style={styles.item}>
                <Text style={styles.itemText}>{item}</Text>
                <View style={styles.choices}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const on = form.ratings[i] === n;
                    return (
                      <Pressable
                        key={n}
                        onPress={() => rate(i, n)}
                        accessibilityRole="radio"
                        disabled={!!busy}
                        accessibilityState={{ checked: on, disabled: !!busy }}
                        accessibilityLabel={`${item}: ${n}, ${paper.scale[n]}`}
                        style={[styles.choice, on && styles.choiceOn]}
                      >
                        <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{n}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </Card>
      ))}

      <Card>
        <Subtitle>Summary</Subtitle>
        <InfoRow label="Rated" value={`${sum.rated} of ${form.ratings.length}`} />
        <InfoRow label="Total" value={`${sum.total} / 100`} />
        <InfoRow label="Grade equivalent" value={sum.grade ?? 'Rate all items first'} />
      </Card>

      <Card>
        <Field
          label="Comments / Suggestions"
          value={form.comments}
          onChangeText={(v) => change('comments', v)}
          multiline
          maxLength={500}
          placeholder="Optional"
          editable={!busy}
        />
        <Muted>About 2 lines fit on the printed form.</Muted>
      </Card>

      {message ? <Notice type={message.type}>{message.text}</Notice> : null}

      {submitted ? (
        <Button title="Save changes" onPress={() => save(true)} loading={busy === 'submit'} disabled={!dirty || !!busy} />
      ) : (
        <>
          <Button title="Submit evaluation" onPress={() => save(true)} loading={busy === 'submit'} disabled={!!busy || sum.grade == null} />
          <Button title="Save draft" variant="secondary" onPress={() => save(false)} loading={busy === 'save'} disabled={!!busy} />
        </>
      )}
      <Button title="Share PDF form" variant="secondary" onPress={sharePdf} loading={busy === 'pdf'} disabled={!!busy || dirty} />
      {dirty ? <Muted style={styles.center}>Save first so the PDF has your latest changes.</Muted> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  flex: { flex: 1 },
  areaHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  areaScore: { fontSize: 15, fontWeight: '800', color: colors.primary },
  item: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  itemText: { fontSize: 14, color: colors.text },
  choices: { flexDirection: 'row', gap: spacing.sm },
  choice: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  choiceOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  choiceText: { fontSize: 16, fontWeight: '700', color: colors.text },
  choiceTextOn: { color: colors.white },
});
