# Passage retrieval across query groups

## 1 Introduction

Retrieval benchmarks often summarize performance with a single aggregate measure. We examine whether that summary captures the behavior of the model on short and long queries.

## 2 Method

We group queries by length before scoring each retrieved passage. All runs use the same candidate set so that differences in coverage can be compared across retrieval methods.

## 3 Results

Overall, the revised retriever found more relevant passages on the demonstration collection. The gains came mainly from longer queries with rare terms, while coverage for short queries changed little.

The two systems reached similar precision among their first results. However, the overlap between their retrieved passages was smaller for queries that contained several distinct clues.

## 4 Limitations

The collection covers a narrow range of search topics and document lengths. The results therefore describe the queries included in this study, and performance on other collections remains to be tested.

## 5 Conclusion

The groupwise breakdown clarifies where the revised retriever improved passage coverage. Future work can test whether the same pattern holds in collections with different query distributions.
