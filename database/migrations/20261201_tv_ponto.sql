CREATE TABLE tv_ponto_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 1,
  settings jsonb NOT NULL
);
INSERT INTO tv_ponto_settings(settings) VALUES (
'{
  "enabled": true,
  "holidays": false,
  "audio": true,
  "alternate": true,
  "volume": 55,
  "interval": 60,
  "duration": 3,
  "testDuration": 30,
  "periods": [
    {
      "id": "entry",
      "name": "Entrada",
      "start": "07:20",
      "end": "07:35",
      "message": "Registre sua entrada antes de iniciar as atividades.",
      "days": [
        1,
        2,
        3,
        4,
        5
      ],
      "enabled": true
    },
    {
      "id": "lunch",
      "name": "Saída para almoço",
      "start": "10:50",
      "end": "11:10",
      "message": "Registre sua saída para o intervalo.",
      "days": [
        1,
        2,
        3,
        4,
        5
      ],
      "enabled": true
    },
    {
      "id": "return",
      "name": "Retorno do almoço",
      "start": "12:50",
      "end": "13:10",
      "message": "Registre seu retorno do intervalo.",
      "days": [
        1,
        2,
        3,
        4,
        5
      ],
      "enabled": true
    },
    {
      "id": "exit",
      "name": "Encerramento da jornada",
      "start": "17:30",
      "end": "17:45",
      "message": "Registre sua saída antes de encerrar a jornada.",
      "days": [
        1,
        2,
        3,
        4,
        5
      ],
      "enabled": true
    }
  ]
}'::jsonb
);
