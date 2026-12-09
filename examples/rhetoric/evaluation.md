# Comparing annotation and scoring decisions

## 1 Related Work

Previous studies distinguish agreement on labels from agreement on the evidence attached to those labels. We use that distinction to frame our comparison of the two scoring rules.

## 2 Experimental Setup

Each scorer receives the same set of model predictions and the same annotation file. We report decisions at the instance level before aggregating across the evaluation collection.

## 3 Results

The two rules returned similar aggregate values for the full set. Their decisions differed most on items with multiple acceptable phrasings, where the same prediction could receive different scores.

Agreement was higher for short instances with a single explicit cue. This pattern was visible in both collections, although the difference was smaller in the collection with shorter passages.

For items with repeated mentions, the relaxed rule accepted more predictions. Inspection of the disagreements showed that repeated mentions could refer to distinct participants in the same passage.

## 4 Discussion

The agreement figures describe scoring behavior on a fixed set of predictions. A different prediction distribution could change the relative frequency of the disagreement types.
