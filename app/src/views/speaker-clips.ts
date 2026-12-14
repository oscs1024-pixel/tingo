/* 对转写的原始片段纠正说话人。段落和展示颜色会变，提交时只用原始下标和稳定的说话人 ID。 */
import { api, meetingPath, url, type MeetingDetail, type SpeakerInfo, type Turn } from "../api";
import { $, $$, closeModal, errorMessage, esc, fmt, ICON, openDialog, toast } from "../dom";
import { speakerName, t } from "../i18n";

export function speakerLabel(d: MeetingDetail, s: SpeakerInfo): string {
  const name = speakerName(s.name);
  return d.speaker_list.some(other => other.index !== s.index && speakerName(other.name) === name)
    ? `${name} · #${(s.id ?? s.index) + 1}` : name;
}

export function assignSpeaker(d: MeetingDetail, turn: Turn, onSaved: (ms: number) => void): void {
  const source = d.speaker_list[turn.color];
  const clips = turn.clips ?? [];
  if (!clips.length || source?.id === undefined || !d.transcript_revision) return;
  const who = speakerLabel(d, source);
  const others = d.speaker_list.filter(s => s.id !== source.id);
  const all = d.turns.filter(tn => tn.color === turn.color).flatMap(tn => tn.clips ?? []);
  const newLabel = t("新增说话人", "New speaker");
  openDialog({
    title: t("标记说话人", "Assign speaker"),
    description: t(`当前为「${who}」。勾选需要修改的片段。`, `Currently assigned to ${who}. Select the clips to change.`),
    body: `
      ${clips.length > 1 ? `<label class="clip-choice"><input id="clipAll" type="checkbox">${t("全选本段", "Select this paragraph")}</label>` : ""}
      <div class="speaker-clips">${clips.map((c, i) => `
        <div class="speaker-clip">
          <input id="clip${i}" type="checkbox" value="${c.index}" ${clips.length === 1 ? "checked" : ""}>
          ${d.audio ? `<button class="ts" data-preview="${i}" aria-label="${t("试听", "Play")} ${fmt(c.start_ms)}">${ICON.play}${fmt(c.start_ms)}</button>` : `<span>${fmt(c.start_ms)}</span>`}
          <label for="clip${i}">${esc(c.text)}</label>
        </div>`).join("")}</div>
      <label class="clip-target">${t("标记为", "Assign to")}
        <select class="input" id="clipTarget">
          ${others.length ? `<option value="">${t("选择说话人", "Choose speaker")}</option>` : ""}
          ${others.map(s => `<option value="${s.id}">${esc(speakerLabel(d, s))}</option>`).join("")}
          <option value="new">＋ ${newLabel}</option>
        </select>
      </label>
      <input class="input" id="clipName" maxlength="40" aria-label="${newLabel}" placeholder="${t("输入新名字", "Enter a name")}" hidden>
      <label class="clip-choice" id="clipMergeRow" hidden><input id="clipMerge" type="checkbox">
        ${esc(t(`合并「${who}」在整场会议的全部 ${all.length} 个片段`, `Merge all ${all.length} clips from ${who} in this meeting`))}
      </label>
      ${d.minutes ? `<small class="clip-note">${t("保存只更新转写。需要同步纪要时，请重新生成。", "Saving updates the transcript. Regenerate minutes separately to reflect the change.")}</small>` : ""}`,
    actions: `<button class="btn" data-close>${t("取消", "Cancel")}</button><button class="btn primary" id="clipSave" disabled></button>`,
  });

  const boxes = $$<HTMLInputElement>(".speaker-clip input");
  const checkAll = document.querySelector<HTMLInputElement>("#clipAll");
  const target = $<HTMLSelectElement>("#clipTarget");
  const name = $<HTMLInputElement>("#clipName");
  const merge = $<HTMLInputElement>("#clipMerge");
  const save = $<HTMLButtonElement>("#clipSave");
  let savedSelection: boolean[] | undefined;
  let saving = false;
  const chosen = () => merge.checked ? all : clips.filter((_, i) => boxes[i].checked);
  const update = () => {
    const existing = !!target.value && target.value !== "new";
    name.hidden = target.value !== "new";
    $("#clipMergeRow").hidden = !existing || all.length <= 1;
    if (!existing) merge.checked = false;
    if (merge.checked) savedSelection ??= boxes.map(box => box.checked);
    boxes.forEach((box, i) => {
      box.disabled = merge.checked;
      if (savedSelection) box.checked = merge.checked || savedSelection[i];
    });
    if (!merge.checked) savedSelection = undefined;
    const count = chosen().length;
    if (checkAll) {
      checkAll.disabled = merge.checked;
      checkAll.indeterminate = !merge.checked && count > 0 && count < clips.length;
      checkAll.checked = merge.checked || count === clips.length;
    }
    save.disabled = saving || !count || !(existing || (!name.hidden && name.value.trim()));
    save.textContent = merge.checked ? t(`合并 ${count} 个片段`, `Merge ${count} clips`)
      : t(`保存（${count}）`, `Save (${count})`);
  };
  if (checkAll) checkAll.onchange = () => {
    boxes.forEach(box => box.checked = checkAll.checked);
    update();
  };
  boxes.forEach(box => box.onchange = update);
  target.onchange = merge.onchange = name.oninput = update;
  update();

  // 单独试听，不改变主播放器的位置；切换片段、关闭弹窗或离开会议即停止。
  const audio = new Audio();
  let playing: HTMLButtonElement | undefined;
  function stop() {
    audio.ontimeupdate = null;
    audio.pause();
    if (playing) playing.innerHTML = ICON.play + fmt(clips[Number(playing.dataset.preview)].start_ms);
    playing = undefined;
  }
  $$<HTMLButtonElement>("[data-preview]").forEach(button => {
    const c = clips[Number(button.dataset.preview)];
    button.onclick = () => {
      const prev = playing;
      stop();
      if (button === prev) return;
      if (!audio.src) audio.src = url(meetingPath(d.id, "/audio"));
      audio.currentTime = c.start_ms / 1000;
      playing = button;
      button.innerHTML = ICON.pause + fmt(c.start_ms);
      const elapsed = () => audio.ended || audio.currentTime * 1000 >= c.end_ms;
      audio.ontimeupdate = () => { if (elapsed()) stop(); }; // 后台网页中动画帧可能暂停
      const check = () => {
        if (playing !== button) return;
        if (!button.isConnected || $("#modal").hidden || elapsed()) stop();
        else requestAnimationFrame(check);
      };
      void audio.play().catch(e => {
        if (playing === button) { stop(); toast(errorMessage(e), true); }
      });
      requestAnimationFrame(check);
    };
  });

  save.onclick = async () => {
    stop();
    saving = save.disabled = true;
    const selected = chosen();
    const at = merge.checked ? turn.start_ms : selected[0].start_ms;
    try {
      await api(meetingPath(d.id, "/speakers/assign"), { method: "PUT", json: {
        revision: d.transcript_revision, source_id: source.id, indices: selected.map(c => c.index),
        ...(target.value === "new" ? { new_name: name.value.trim() } : { target_id: Number(target.value) }),
      } });
      if (save.isConnected) closeModal();
      onSaved(at);
    } catch (e) {
      saving = false;
      if (save.isConnected) update();
      toast(errorMessage(e), true);
    }
  };
}
