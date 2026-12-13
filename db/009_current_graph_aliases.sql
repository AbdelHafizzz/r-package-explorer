CREATE VIEW phase2_current_graph_aliases AS
 SELECT a.* FROM phase2_graph_aliases a
 JOIN phase2_current_graph_evidence e ON e.id=a.evidence_id AND e.node_id=a.node_id;
