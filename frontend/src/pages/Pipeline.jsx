import { useState, useMemo } from "react";
import { Badge, Btn, Card, Section, Stat, Input, Select, Modal } from "../components/UI";
import { Icons } from "../components/Icons";
import { fmtNum } from "../utils/constants";

const STAGES = [
  { id: "interested", label: "Interested", color: "var(--accent)" },
  { id: "meeting_booked", label: "Meeting Booked", color: "var(--purple)" },
  { id: "proposal", label: "Proposal Sent", color: "var(--yellow)" },
  { id: "closed_won", label: "Closed Won", color: "var(--green)" },
  { id: "closed_lost", label: "Closed Lost", color: "var(--text3)" },
];

export const Pipeline = ({ state, showToast, apiCall, onNavigate }) => {
  const [editingLead, setEditingLead] = useState(null);
  const [dealValue, setDealValue] = useState("0");
  const [addOpen, setAddOpen] = useState(false);
  const [pickLeadId, setPickLeadId] = useState("");
  const [pickStage, setPickStage] = useState("interested");
  const [pickValue, setPickValue] = useState("1500");

  const pipelineLeads = useMemo(() => {
    return (state.leads || []).filter((l) => {
      const stage = l.pipeline_stage || (l.category === "interested" ? "interested" : "new");
      return stage !== "new" || l.category === "interested" || l.category === "meeting_booked" || l.category === "won";
    });
  }, [state.leads]);

  const getStage = (l) => {
    if (l.pipeline_stage && l.pipeline_stage !== "new") return l.pipeline_stage;
    if (l.category === "won") return "closed_won";
    if (l.category === "meeting_booked") return "meeting_booked";
    return "interested";
  };

  const totalValue = pipelineLeads
    .filter((l) => getStage(l) !== "closed_lost")
    .reduce((sum, l) => sum + (Number(l.deal_value) || 0), 0);

  const wonValue = pipelineLeads
    .filter((l) => getStage(l) === "closed_won")
    .reduce((sum, l) => sum + (Number(l.deal_value) || 0), 0);

  const moveStage = async (leadId, stage) => {
    try {
      await apiCall(`/leads/${leadId}/pipeline`, "PATCH", { pipeline_stage: stage });
      showToast(`Moved to ${stage.replace("_", " ")}`);
      window.dispatchEvent(new CustomEvent("of-refresh-state"));
    } catch { }
  };

  const saveDealValue = async () => {
    if (!editingLead) return;
    try {
      await apiCall(`/leads/${editingLead.id}/pipeline`, "PATCH", { deal_value: parseFloat(dealValue) || 0 });
      showToast("Deal value updated");
      setEditingLead(null);
      window.dispatchEvent(new CustomEvent("of-refresh-state"));
    } catch { }
  };

  const addToPipeline = async () => {
    if (!pickLeadId) { showToast("Select a lead", "error"); return; }
    try {
      await apiCall(`/leads/${pickLeadId}/pipeline`, "PATCH", {
        pipeline_stage: pickStage,
        deal_value: parseFloat(pickValue) || 0,
      });
      showToast("Lead added to pipeline");
      setAddOpen(false);
      window.dispatchEvent(new CustomEvent("of-refresh-state"));
    } catch { }
  };

  return (
    <Section
      title="CRM Pipeline"
      sub="Track interested prospects, booked meetings, and closed revenue"
      action={<Btn onClick={() => setAddOpen(true)} icon={Icons.plus(14)}>Add Opportunity</Btn>}
    >
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
        <Stat label="Open Pipeline Value" value={`$${fmtNum(totalValue)}`} color="var(--accent)" icon={Icons.trendingUp(18)} />
        <Stat label="Active Opportunities" value={fmtNum(pipelineLeads.length)} color="var(--purple)" icon={Icons.target(18)} />
        <Stat label="Closed Won Revenue" value={`$${fmtNum(wonValue)}`} color="var(--green)" icon={Icons.award(18)} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(220px, 1fr))", gap: 14, overflowX: "auto", paddingBottom: 8 }}>
        {STAGES.map((stage) => {
          const items = pipelineLeads.filter((l) => getStage(l) === stage.id);
          const stageSum = items.reduce((s, l) => s + (Number(l.deal_value) || 0), 0);
          return (
            <Card key={stage.id} style={{ padding: 14, background: "var(--bg0)", display: "flex", flexDirection: "column", gap: 10, minHeight: 420 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 8, borderBottom: `2px solid ${stage.color}` }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, color: "var(--text0)" }}>{stage.label}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text2)", marginTop: 2 }}>${fmtNum(stageSum)}</div>
                </div>
                <span style={{ background: "var(--bg2)", color: "var(--text1)", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99 }}>
                  {items.length}
                </span>
              </div>

              {items.length === 0 ? (
                <div style={{ padding: "28px 10px", textAlign: "center", color: "var(--text3)", fontSize: 12 }}>No deals</div>
              ) : (
                items.map((l) => (
                  <div
                    key={l.id}
                    style={{
                      background: "#ffffff",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: 12,
                      boxShadow: "var(--shadow-sm)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: "var(--text0)" }}>
                        {l.first_name} {l.last_name || ""}
                      </div>
                      <button
                        onClick={() => { setEditingLead(l); setDealValue(String(l.deal_value || 0)); }}
                        style={{ background: "var(--accent-soft)", color: "var(--accent)", border: "none", borderRadius: 6, padding: "2px 7px", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}
                        title="Edit deal value"
                      >
                        ${fmtNum(l.deal_value || 0)}
                      </button>
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {l.company || l.email}
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 2 }}>
                      <Select
                        value={stage.id}
                        onChange={(e) => moveStage(l.id, e.target.value)}
                        style={{ marginBottom: 0, fontSize: 11.5, padding: "4px 6px" }}
                        options={STAGES.map((s) => ({ value: s.id, label: s.label }))}
                      />
                      {onNavigate && (
                        <Btn size="sm" variant="ghost" onClick={() => onNavigate("unibox")} title="Open Unibox">
                          {Icons.inbox(13)}
                        </Btn>
                      )}
                    </div>
                  </div>
                ))
              )}
            </Card>
          );
        })}
      </div>

      {editingLead && (
        <Modal title="Update Deal Value" subtitle={`${editingLead.first_name} ${editingLead.last_name || ""} (${editingLead.email})`} onClose={() => setEditingLead(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Input label="Deal Value (USD)" type="number" value={dealValue} onChange={(e) => setDealValue(e.target.value)} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Btn variant="secondary" onClick={() => setEditingLead(null)}>Cancel</Btn>
              <Btn onClick={saveDealValue}>Save Value</Btn>
            </div>
          </div>
        </Modal>
      )}

      {addOpen && (
        <Modal title="Add Opportunity to Pipeline" subtitle="Promote any lead into your sales pipeline" onClose={() => setAddOpen(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Select
              label="Lead"
              value={pickLeadId}
              onChange={(e) => setPickLeadId(e.target.value)}
              options={[
                { value: "", label: "Select a lead..." },
                ...(state.leads || []).slice(0, 100).map((l) => ({ value: l.id, label: `${l.first_name} ${l.last_name || ""} (${l.email})` })),
              ]}
            />
            <Select label="Stage" value={pickStage} onChange={(e) => setPickStage(e.target.value)} options={STAGES.map((s) => ({ value: s.id, label: s.label }))} />
            <Input label="Estimated Deal Value ($)" type="number" value={pickValue} onChange={(e) => setPickValue(e.target.value)} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Btn variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Btn>
              <Btn onClick={addToPipeline}>Add to Pipeline</Btn>
            </div>
          </div>
        </Modal>
      )}
    </Section>
  );
};
