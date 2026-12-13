# Retail & E-Commerce Analytics

A Big Data engineering project that combines **Apache Kafka streaming**, **Hadoop HDFS**, and **Hadoop MapReduce** to analyse retail purchase activity. The real-time pipeline calculates the **Top 20 products in a rolling 60-minute event-time window** and serves the results through a Flask API to a lightweight web dashboard.

<p align="center">
  <strong>Stream retail events · Analyse purchase trends · Compare real-time and batch results</strong>
</p>

---

## Overview

Retail analytics is often performed on historical data, which makes it difficult to understand what customers are purchasing right now. This project demonstrates an end-to-end workflow using the Instacart Market Basket Analysis dataset.

The system:

1. Prepares historical order and product data as transaction records.
2. Replays transactions as purchase events through an Apache Kafka topic.
3. Consumes the stream and maintains a 60-minute sliding window.
4. Aggregates product quantities and identifies the Top 20 products in that window.
5. Exposes the latest real-time result through a Flask REST endpoint.
6. Displays the result in a browser-based dashboard.
7. Provides a separate batch-processing path using Hadoop HDFS and MapReduce for offline analysis.

## Architecture

```text
 Instacart CSV dataset
         |
         v
  preprocessing/
         |
         v
 data/prepared_transactions.csv
         |
         v
   Kafka Producer
         |
         v
 Apache Kafka
 purchase_events (3 partitions)
       /   \
      /     \
     v       v
Real-time   Batch consumer
consumer        |
     |          v
     |     data/hdfs_batches/
     |          |
     |          v
     |       Hadoop HDFS
     |          |
     |          v
     |    Hadoop MapReduce
     |          |
     |          v
     |    Top products CSV
     v
60-minute sliding window
     |
     v
data/top20_realtime.json
     |
     v
   Flask API
     |
     v
 HTML / CSS / JavaScript Dashboard
```

## Technology Stack

| Area | Technologies |
|---|---|
| Programming language | Python |
| Event streaming | Apache Kafka 4.1.1 |
| Stream processing | Python, kafka-python, sliding-window aggregation |
| Distributed storage | Hadoop HDFS |
| Batch processing | Hadoop MapReduce |
| Backend API | Flask, Flask-CORS |
| Dashboard | HTML, CSS, JavaScript |
| Infrastructure | Docker, Docker Compose |
| Dataset | Instacart Market Basket Analysis |

## Repository Structure

```text
retail-ecommerce-analytics/
├── backend/
│   └── app.py                    # Flask API
├── dashboard/
│   ├── index.html                # Dashboard interface
│   ├── script.js                 # API calls and dashboard rendering
│   └── style.css                 # Dashboard styling
├── kafka/
│   ├── docker-compose.yml        # Kafka KRaft single-node setup
│   ├── producer.py               # Publishes purchase events
│   ├── consumer.py               # Collects events into a batch CSV
│   └── realtime_consumer.py      # 60-minute sliding-window analytics
├── mapreduce/                    # Hadoop MapReduce jobs
├── preprocessing/                # Dataset preparation scripts
├── dataset/                      # Raw dataset files (download separately)
├── data/                         # Generated/intermediate analytics data
├── .github/workflows/            # GitHub Actions workflows
├── .gitignore
└── README.md
```

> The `data/` directory and raw dataset files are generated or supplied locally and may not be present in a fresh clone. The large raw dataset is intentionally not committed to the repository.

## Dataset Setup

This project uses the [Instacart Market Basket Analysis dataset on Kaggle](https://www.kaggle.com/c/instacart-market-basket-analysis/data).

Download the dataset and place the required CSV files inside a root-level `dataset/` directory:

| File | Purpose |
|---|---|
| `orders.csv` | Order and timing information |
| `products.csv` | Product names and identifiers |
| `aisles.csv` | Aisle metadata |
| `departments.csv` | Department metadata |
| `order_products__prior.csv` | Products in prior orders |
| `order_products__train.csv` | Products in training orders |

Run the preparation script(s) in `preprocessing/` to generate:

```text
data/prepared_transactions.csv
```

The Kafka producer reads this prepared transaction file. Make sure it exists before starting the streaming pipeline.

## Prerequisites

- Python 3.9 or later
- Docker Desktop with Docker Compose
- Hadoop HDFS available through a NameNode and DataNode for the batch-processing workflow
- The Instacart dataset and prepared transaction CSV

Install the Python dependencies used by the producer, consumers, and API:

```bash
python -m pip install kafka-python Flask flask-cors pandas
```

## Run the Real-Time Pipeline

Run the following commands from the repository root. Keep the producer, consumer, API, and dashboard running in separate terminals.

### 1. Start Kafka

The repository includes a single-node Kafka KRaft configuration.

```bash
docker compose -f kafka/docker-compose.yml up -d
docker ps
```

Kafka is exposed at `localhost:9092`.

### 2. Create the Kafka topic

Create the topic with three partitions:

```bash
docker exec retail-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --create --if-not-exists --topic purchase_events --partitions 3 --replication-factor 1
```

Verify the topic:

```bash
docker exec retail-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list
```

### 3. Start the real-time consumer

In a new terminal:

```bash
python kafka/realtime_consumer.py
```

The consumer subscribes to `purchase_events`, maintains the rolling event-time window, and writes its latest aggregation to `data/top20_realtime.json`.

### 4. Start the producer

In another terminal:

```bash
python kafka/producer.py
```

The producer reads `data/prepared_transactions.csv` and publishes purchase events to Kafka. The current demo configuration sends up to 800 records with a delay between messages.

### 5. Start the Flask API

In another terminal:

```bash
python backend/app.py
```

The API runs at:

- API root: [http://localhost:5000/](http://localhost:5000/)
- Top products: [http://localhost:5000/api/top-products](http://localhost:5000/api/top-products)

### 6. Start the dashboard

In another terminal:

```bash
python -m http.server 8000 --directory dashboard
```

Open [http://localhost:8000](http://localhost:8000) in your browser.

## Real-Time Processing

The streaming consumer uses a **60-minute event-time sliding window**.

- Each Kafka message represents a purchase event with an event timestamp, order ID, product ID, product name, and quantity.
- Events are added to an in-memory queue.
- Events older than the current 60-minute window are removed.
- Quantities are aggregated by product.
- The 20 products with the highest aggregated quantities are written to `data/top20_realtime.json`.
- The Flask API reads the JSON output, and the dashboard retrieves the latest data.

The real-time output includes window metadata, event counts, the latest event, and the Top 20 product list.

## Batch Processing: Kafka, HDFS & MapReduce

The repository also contains a separate batch-oriented path:

1. `kafka/consumer.py` consumes purchase events and writes them to `data/hdfs_batches/purchase_batch.csv`.
2. The generated batch file can be staged in Hadoop HDFS.
3. The Hadoop MapReduce jobs in `mapreduce/` perform offline purchase aggregation.
4. The batch result is written as `data/top20_products.csv` for comparison with the streaming output.

**HDFS note:** The HDFS NameNode and DataNode must be running in your Hadoop environment before carrying out the HDFS and MapReduce steps. Container names and Hadoop commands can differ between environments, so use the configuration of your local Hadoop setup.

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Returns API status |
| GET | `/api/top-products` | Returns the latest real-time Top 20 result |

Example response shape from `/api/top-products`:

```json
{
  "window_minutes": 60,
  "total_events_in_window": 120,
  "total_events_received": 120,
  "top_products": [
    {
      "product_id": 123,
      "product_name": "Example product",
      "units_sold": 15
    }
  ]
}
```

The values above illustrate the response structure; actual values depend on the events processed.

## Troubleshooting

| Problem | What to check |
|---|---|
| Kafka connection refused | Confirm the Kafka container is running and port `9092` is available. |
| Topic not found | Create or verify the `purchase_events` topic. |
| Prepared CSV not found | Run the preprocessing scripts and confirm `data/prepared_transactions.csv` exists. |
| API returns 404 for top products | Start the real-time consumer and wait for it to write the JSON output. |
| Dashboard cannot fetch API data | Confirm Flask is running on port `5000` and check browser/network errors. |
| HDFS operation fails | Confirm the NameNode and DataNode are healthy and the HDFS configuration is correct. |

## Key Concepts Demonstrated

- Event-driven data pipelines
- Kafka producers, consumers, topics, and partitions
- Event-time stream processing
- Sliding-window aggregation
- Distributed storage with HDFS
- Batch processing with Hadoop MapReduce
- REST API development with Flask
- Containerised infrastructure with Docker Compose

## Future Enhancements

- Package the complete application and Hadoop services into a unified deployment workflow.
- Replace dashboard polling with Server-Sent Events or WebSockets.
- Add product-category and department-level trend analysis.
- Add automated tests and expand GitHub Actions CI.
- Add persistent state and fault-tolerant stream processing.

## Author

**Harshavardhana V**  
Computer Science Engineering | Dayananda Sagar College of Engineering, Bengaluru

[GitHub: @Harshavardhana-v](https://github.com/Harshavardhana-v)

---

If you find this project useful, consider giving the repository a star.
